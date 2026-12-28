-- SelfHealthDepletion 2.0 - Dauntless Forever 1.14.7 (UE4SS, Lua)
--
-- Press a key and YOUR Slayer goes down (bleedout), like being defeated.
-- Changed for the Mods tab of the Dauntless mods: it works in a group as well, for each player's own Slayer. The host
-- and whoever presses the key need the mod.
--
-- Change the key in CONFIG below (restart the game afterwards). The launcher's "servers" option must be on
-- (Mods page, "servers" button): the server is the one that applies the change.
--
-- How it works
--   CLIENT: the key press drops a small request file, and calls ServerToggleAILogging: a call to the server that the
--           game never makes itself and that does nothing in it. It tells the server which player it came from.
--   SERVER: sets the health of that player's Slayer to 0, and the game starts the bleedout through its normal flow.
--           The file cannot say who sent it, so it only counts for a Slayer who is alone (and works without the call).
--   (Calls from Lua only reach the server with the changed UE4SS.dll that the Mods tab puts in place.)

------------------------------------------------------------
-- CONFIG
------------------------------------------------------------
local CONFIG = {
    KEY       = Key.F5,
    MODIFIERS = {},      -- e.g. { ModifierKey.CONTROL } for Ctrl+F5
    COOLDOWN  = 3.0,     -- minimum seconds between uses
    DEBUG     = false,   -- true = also log ignored requests
}

local MOD_NAME       = "SelfHealthDepletion"
local CHARACTER_TICK = "/Game/Blueprints/BP_PlayerCharacter.BP_PlayerCharacter_C:ReceiveTick"

------------------------------------------------------------
-- ROLE AND UTILITIES
------------------------------------------------------------
local appdata = os.getenv("LOCALAPPDATA") or ""
local role, ipc_root

if os.getenv("GAMESERVER_BINARY_PATH") then return end  -- server of another game version (1.6.2)

local home_at = string.find(appdata, "\\home\\AppData\\Local", 1, true)
if home_at then
    role, ipc_root = "Client", string.sub(appdata, 1, home_at - 1)
else
    local root, tag = string.match(appdata, "^(.-)\\(srvhome%d*)\\AppData\\Local")
    if tag == "srvhome" then return end  -- Ramsgate (city) server
    if tag then role, ipc_root = "Server", root end
end
if not role then print("[" .. MOD_NAME .. "] Unknown process; mod inactive.\n") return end

local REQUEST_PATH = ipc_root .. "\\" .. MOD_NAME .. "-request.txt"

local function log(msg)
    local line = string.format("%s[%s][%s] %s\n", os.date("[%Y-%m-%d %H:%M:%S] "), MOD_NAME, role, msg)
    print(line)
    local f = io.open(appdata .. "\\" .. MOD_NAME .. ".log", "a")
    if f then f:write(line) f:close() end
end

local function safe(fn) local ok, r = pcall(fn) if ok then return r end end
local function alive(o) return o ~= nil and safe(function() return o:IsValid() end) == true end
local function short_name(o)
    local full = safe(function() return o:GetFullName() end) or ""
    return string.match(full, "([^%.]+)$") or full
end

log(MOD_NAME .. " 2.0 started")

------------------------------------------------------------
-- CLIENT
------------------------------------------------------------
if role == "Client" then
    local wanted = false
    RegisterKeyBindAsync(CONFIG.KEY, CONFIG.MODIFIERS, function()
        local f = io.open(REQUEST_PATH, "w")
        if f then f:write(os.time() .. "-" .. math.random(100000, 999999)) f:close() end
        wanted = true
        log("Key pressed")
    end)
    -- functions of the game may only be called on its own thread: in the next tick of a Slayer
    local hooked = false
    LoopAsync(1000, function()
        if not hooked then
            hooked = pcall(function() RegisterHook(CHARACTER_TICK, function()
                if not wanted then return end
                wanted = false
                for _, ctrl in pairs(safe(function() return FindAllOf("PlayerController") end) or {}) do
                    if alive(ctrl) and alive(safe(function() return ctrl.Player end)) then
                        local ok, err = pcall(function() ctrl:ServerToggleAILogging() end)
                        log(ok and "Hunt server told" or ("Hunt server not told: " .. tostring(err)))
                        return
                    end
                end
            end) end)
        end
        return hooked
    end)
    log("Key registered")
    return
end

------------------------------------------------------------
-- SERVER
------------------------------------------------------------
local last_used, jobs = {}, {}   -- time of the last use for each Slayer; Slayers waiting for a follow-up log line
local last_id, last_poll, last_tick = nil, 0, 0

-- Everyone's Slayer on this server
local function slayers()
    local seen, list = {}, {}
    for _, ctrl in pairs(safe(function() return FindAllOf("PlayerController") end) or {}) do
        local pawn = alive(ctrl) and safe(function() return ctrl.Pawn end)
        if alive(pawn) and not seen[short_name(pawn)] then seen[short_name(pawn)] = true list[#list + 1] = pawn end
    end
    return list
end

local function health_set(char)
    local name = short_name(char)
    if name == "" then return end
    for _, hs in pairs(safe(function() return FindAllOf("ArchonHealthAttributeSet") end) or {}) do
        if alive(hs) and string.find(safe(function() return hs:GetFullName() end) or "", name, 1, true) then return hs end
    end
end

local function bleedout_state(char)
    local comp = safe(function() return char.BleedoutComponent end)
    return alive(comp) and safe(function() return comp:GetCurrentBleedoutState() end)
end

-- Health to 0; the game's bleedout flow does the rest.
local function go_down(char)
    local name, now = short_name(char), os.clock()
    local hs = health_set(char)
    local health = alive(hs) and safe(function() return hs.CurrentHealth end)
    local reason =
        (now - (last_used[name] or -1e9) < CONFIG.COOLDOWN and "cooldown") or
        (bleedout_state(char) ~= 0 and "already down") or
        (type(health) ~= "number" and "no health set") or
        (health <= 0 and "health is 0") or nil
    if reason then
        if CONFIG.DEBUG then log("Ignored " .. name .. ": " .. reason) end
        return
    end
    if not pcall(function() hs.CurrentHealth = 0.0 end) then log("Could not write health of " .. name) return end
    last_used[name] = now
    jobs[#jobs + 1] = { char = char, name = name, t0 = now }
    log(string.format("%s: health %.1f -> 0", name, health))
end

-- 3 s after going down, report what the game says (health and bleedout state)
local function check_jobs()
    local keep = {}
    for _, job in ipairs(jobs) do
        if os.clock() - job.t0 < 3 then
            keep[#keep + 1] = job
        elseif alive(job.char) then
            local hs = health_set(job.char)
            log(string.format("%s: after 3 s health=%s, bleedout state=%s", job.name,
                tostring(alive(hs) and safe(function() return hs.CurrentHealth end)), tostring(bleedout_state(job.char))))
        end
    end
    jobs = keep
end

local function poll_request()
    local f = io.open(REQUEST_PATH, "r")
    if not f then return end
    local id = f:read("*a")
    f:close()
    if not id or id == "" then return end  -- client still writing
    os.remove(REQUEST_PATH)
    if id == last_id then return end
    last_id = id
    if os.time() - (tonumber(string.match(id, "^%d+")) or 0) > 3 then return end  -- pressed in Ramsgate, say: not for this hunt
    local list = slayers()
    if #list == 1 then go_down(list[1]) end   -- in a group the call below says whose key it was
end

local function pump()
    check_jobs()
    if os.clock() - last_poll >= 0.25 then
        last_poll = os.clock()
        poll_request()
    end
end

local hooked = false
LoopAsync(3000, function()  -- hook the Slayer tick as soon as the game has loaded it
    if not hooked and safe(function() return StaticFindObject(CHARACTER_TICK) end) then
        hooked = pcall(function() RegisterHook(CHARACTER_TICK, function() last_tick = os.clock() pump() end) end)
        if hooked then log("Tick hook registered") end
    end
    return hooked
end)

LoopAsync(250, function()  -- fallback if the tick hook is not firing
    if os.clock() - last_tick > 1.0 then pump() end
    return false
end)

local told = pcall(RegisterHook, "/Script/Engine.PlayerController:ServerToggleAILogging", function(context)
    local slayer = safe(function() return context:get().Pawn end)
    if alive(slayer) then safe(function() go_down(slayer) end) end
end)
log("Server ready" .. (told and "" or ", but not for groups"))
