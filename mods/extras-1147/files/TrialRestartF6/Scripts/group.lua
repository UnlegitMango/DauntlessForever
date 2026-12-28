-- Restart in a group (trials and gauntlets), and in a gauntlet played alone. Written for the Mods tab of the Dauntless mods.
-- Someone presses F6, everyone is asked in the game's own notification, and once everyone has pressed F6 the hunt server
-- loads its map again: the same trial or gauntlet from the start, on the same server, with everyone in it.
-- (A trial played alone keeps its own restart without loading: logic.lua.)
--
-- How a press gets here: the game has a call from the player to the server for its "Retry" on the results screen,
-- ServerSetUserWantsToRetryMatch(true or false). The results screen always CHANGES the value. The mod sends the value it
-- already has: that changes nothing for the game, and is how a press of F6 is told from the results screen.
local G = {}
local VOTE = 30             -- seconds to accept
local AGAIN = 5             -- seconds after a vote that failed before the next one
local ON_HUNT, END_OF_HUNT = 2, 4
local TRAVEL = 20           -- seconds given to the old map to go away

local function get(fn, fallback)
    local ok, result = pcall(fn)
    if ok and result ~= nil then return result end
    return fallback
end
local function valid(o) return o ~= nil and get(function() return o:IsValid() end) == true end

-- "trial", "gauntlet" or nothing (town, hunting grounds, escalations)
local function place(context)
    local here = get(function() return context:GetWorld() end)
    if not valid(here) then return end
    local gm, gs = get(function() return here.AuthorityGameMode end), get(function() return here.GameState end)
    if not valid(gm) or not valid(gs) then return end
    local class = get(function() return gs:GetFullName():match("^%S+"):lower() end, "")
    if class:find("gauntlet") then return "gauntlet", gm, gs end
    if get(function() return gm:GetFullName():find("IslandArena") end) and valid(get(function() return gs.arena_gamestate_bpc end)) then
        return "trial", gm, gs
    end
end

local function plain(text)
    text = get(function() return text:ToString() end) or (type(text) == "string" and text) or ""
    text = text:gsub("[%c]", "")
    return text ~= "" and #text <= 40 and text or "A player"
end

-- Real players only: the game records a replay through a controller of its own (on a "Demo" connection).
local function players()
    local list = {}
    for _, c in ipairs(get(function() return FindAllOf("PlayerController") end, {})) do
        local connection = valid(c) and get(function() return c.Player end)
        if valid(connection) and not get(function() return connection:GetFName():ToString():find("Demo") end) then
            local ps = get(function() return c.PlayerState end)
            if valid(ps) then
                list[#list + 1] = { pc = c, id = ps:GetAddress(), name = plain(get(function() return ps:GetPlayerName() end)) }
            else
                list[#list + 1] = { pc = c, id = "none" .. #list, name = "A player" }     -- still joining: has to accept too
            end
        end
    end
    return list
end

local function asText(words)
    local t = get(function() return StaticFindObject("/Script/Engine.Default__KismetTextLibrary"):Conv_StringToText(words) end)
    if type(t) == "userdata" then return t end
    return FText(words)
end

-- the game's own notification, shown by the server: also on the screen of a player without the mod
local function tell(state, p, title, words, seconds)
    local ok, problem = pcall(function() p.pc:ClientShowCustomNoImagePopup(asText(title), asText(words), seconds) end)
    if not ok and not state.tellFailed then
        state.tellFailed = true
        state.log("group: the message could not be shown: " .. tostring(problem))
    end
end

local function missing(vote, list)
    local names, count = {}, 0
    for _, p in ipairs(list) do
        if vote.yes[p.id] then count = count + 1 else names[#names + 1] = p.name end
    end
    return names, count
end

local function ask(state, vote, list)
    local names, count = missing(vote, list)
    local left = math.max(3, math.floor(vote.till - os.clock()))
    for _, p in ipairs(list) do
        if vote.yes[p.id] then
            tell(state, p, "Restart: " .. count .. " of " .. #list .. " accepted", "Waiting for " .. table.concat(names, ", "), 5.0)
        else
            tell(state, p, vote.by .. " wants to restart", "Press F6 to accept (" .. left .. " seconds). Do nothing to keep playing.", 10.0)
        end
    end
    state.log("group: " .. count .. " of " .. #list .. " accepted")
end

local function agreed(state, list, now)
    state.vote = nil
    state.goAt = now + 1.5
    for _, p in ipairs(list) do
        if #list > 1 then tell(state, p, "Everyone accepted", "Restarting now.", 4.0) end
        get(function() p.pc:ClientMessage("TrialRestartF6:newmap", FName("Event"), 0.0); return true end)
    end
end

local function go(state, kind, gm, now)
    state.log("group: loading the " .. kind .. " again")
    local ok, problem = pcall(function() gm:RestartGame() end)
    if not ok then state.log("group: RestartGame failed: " .. tostring(problem)) state.goAt = nil return end
    -- everything noted about the attempt given up goes: the new one is a first arrival
    for key in pairs(state) do
        if key ~= "log" and key ~= "seen" and key ~= "nextPoll" and key ~= "presses" then state[key] = nil end
    end
    state.presses = {}
    state.leaving = now
end

-- true: this is ours, logic.lua leaves it alone. asked: F6 on this PC (the host's).
function G.tick(state, context, source, asked)
    local presses = state.presses
    if state.leaving then
        state.presses = {}
        local kind, gm = place(context)
        local gone = os.clock() - state.leaving
        local age = kind and get(function() return gm:GetGameTimeSinceCreation() end)
        if age and age < gone - 0.5 then                    -- the new map
            state.log(string.format("group: the %s is there again after %.0f s", kind, gone))
            state.leaving = nil
            return false
        end
        if gone < TRAVEL or (not kind and gone < 120) then return true end
        state.log("group: the map was not loaded again")
        state.leaving = nil
        return false
    end
    if not asked and #presses == 0 and not state.vote and not state.goAt then return false end
    state.presses = {}

    local now = os.clock()
    local kind, gm, gs = place(context)
    if not kind then
        state.vote, state.goAt = nil, nil
        return false
    end
    if state.goAt then
        if now >= state.goAt then go(state, kind, gm, now) end
        return true
    end
    local vote = state.vote
    if not asked and #presses == 0 and now < vote.nextLook and now < vote.till then return false end

    local list = players()
    if #list == 0 then return false end
    if #list == 1 and kind == "trial" then
        state.vote = nil
        return false                                        -- the restart without loading
    end

    local pressed = {}
    for _, p in ipairs(list) do
        for _, id in ipairs(presses) do if id == p.id then pressed[#pressed + 1] = p end end
    end
    if #list == 1 and (asked or #pressed > 0) then pressed = { list[1] } end
    if asked and #pressed == 0 and not vote then state.log("group: F6 on the host's PC, its vote is on its way") end

    if #pressed > 0 then
        local sub = get(function() return gs.InProgressGameSubState end)
        if sub ~= ON_HUNT and sub ~= END_OF_HUNT then
            state.log("group: not on the hunt yet (substate " .. tostring(sub) .. ")")
            tell(state, pressed[1], "Restart", "You can restart once you have landed.", 4.0)
            return true
        end
        if not vote then
            if now < (state.voteAgain or 0) then return true end
            vote = { yes = {}, by = pressed[1].name, till = now + VOTE, count = 0 }
            state.vote = vote
            state.log("group: " .. #list .. " players, a restart of the " .. kind .. " is asked for")
        end
        for _, p in ipairs(pressed) do vote.yes[p.id] = true end
    end
    if not vote then return kind == "gauntlet" or asked end

    vote.nextLook = now + 2
    local names, count = missing(vote, list)                -- someone may have left meanwhile
    if #names == 0 then
        agreed(state, list, now)
    elseif now >= vote.till then
        state.vote, state.voteAgain = nil, now + AGAIN
        state.log("group: not everyone accepted")
        for _, p in ipairs(list) do tell(state, p, "No restart", "Not everyone accepted.", 4.0) end
    elseif count ~= vote.count then
        vote.count = count
        ask(state, vote, list)
    end
    return asked or #pressed > 0
end

return G
