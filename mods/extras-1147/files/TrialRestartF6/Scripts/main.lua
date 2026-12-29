-- Trials and Gauntlet Reset (TrialRestartF6), made by Fadopp: F6 during a trial goes back to the airship, on the same server (no loading).
-- Changed for the Mods tab of the Dauntless mods: never in an escalation, logs that do not grow for ever, and group.lua:
-- in a group and in gauntlets everyone is asked first. See logic.lua for the restart of a trial played alone.
-- The same file runs in the player's game and in the hidden server copies. F6 reaches the server two ways:
--   * the server sees the key itself (UE4SS reads the keyboard whenever a game window is in front);
--   * the player's game writes request.txt.
-- Those two only work on the host's PC. For a group, the player's game also makes a call to the server (group.lua).
local here = debug.getinfo(1, "S").source:sub(2):gsub("[^\\/]*$", "")
local root = here .. ".." .. "\\"
local requestFile = root .. "request.txt"
local isServer = os.getenv("D1147_SERVER") == "1"

local function append(path, text)
    local f = io.open(path, "a")
    if f then f:write(os.date("%H:%M:%S ") .. text .. "\n"); f:close() end
end

local function readFile(path)
    local f = io.open(path, "r")
    if not f then return "" end
    local text = f:read("*a") or ""
    f:close()
    return text
end

-- a log of an earlier day that has become long is started again
local function trimLog(path)
    local f = io.open(path, "r")
    if not f then return end
    local size = f:seek("end") or 0
    f:close()
    if size > 500000 then os.remove(path) end
end

-- Whatever holds the game for long is seen as a freeze: noted in the log, to tell the mod's freezes from others.
local function timed(path, label, fn)
    local started = os.clock()
    fn()
    local took = (os.clock() - started) * 1000
    if took >= 25 then append(path, string.format("slow: %s took %.0f ms", label, took)) end
end

if not isServer then
    local clientLog = root .. "client.log"
    trimLog(clientLog)
    local last = nil
    local voteWanted, answerWanted = false, false       -- sent from the game thread, below
    -- F6 restarts the trial. F4 does the same, and the next arrival cinematic is skipped.
    local function ask(key, skip)
        if last and os.clock() - last < 3 then return end
        last = os.clock()
        local f = io.open(requestFile, "w")
        if f then f:write(tostring(os.time()) .. (skip and " skip" or "")); f:close() end
        voteWanted = true
        append(clientLog, key .. " pressed")
    end
    RegisterKeyBind(Key.F6, function() ask("F6", false) end)
    RegisterKeyBind(Key.F4, function() ask("F4", true) end)

    -- At the first departure the airship screen stays black until the arrival cinematic starts, and is closed by it.
    -- It links itself to a cinematic only as it opens. After a restart it may open before the new cinematic has
    -- reached this side: it would then close as soon as it has faded to black, showing the arena for 3 seconds. Such a
    -- screen is taken down here, and the game's own handling of the same update (this runs ahead of it) opens a new one.
    local function reopenUnlinkedScreen()
        for _, screen in ipairs(FindAllOf("AirshipScreen") or {}) do
            local ok, unlinked = pcall(function()
                return screen:IsValid() and screen:IsInViewport() and not screen.bWillCloseByCinematic
            end)
            if ok and unlinked then
                pcall(function()
                    local hud = FindFirstOf("BPH_ArchonHUD_C")
                    if not hud:IsValid() then return end
                    screen:Close(false)
                    screen:CloseCountdownWidget()   -- closing leaves a countdown bar, it would stay over the cinematic
                    hud.bAirshipUIActive = false
                    append(clientLog, "airship screen opened ahead of the cinematic: opened again")
                end)
            end
        end
    end
    -- Should the screen still be there a second into the cinematic, the server says so and it is closed here: it would
    -- hide the whole cinematic.
    local function closeAirshipScreens()
        local count = 0
        for _, screen in ipairs(FindAllOf("AirshipScreen") or {}) do
            local ok, shown = pcall(function() return screen:IsValid() and screen:IsInViewport() end)
            if ok and shown and pcall(function() screen:Close(true) end) then count = count + 1 end
        end
        return count
    end
    -- Should that fail, the screen would stay over the fight, with the mouse cursor: closed here once landed.
    local function closeLeftOverScreen()
        local closed = 0
        for _, w in ipairs(FindAllOf("UserWidget") or {}) do
            local ok, shown = pcall(function() return w:IsInViewport() and w:GetClass():GetFName():ToString():find("^airship") ~= nil end)
            if ok and shown then
                pcall(function() w:RemoveFromParent() end)
                closed = closed + 1
            end
        end
        if closed == 0 then return end
        pcall(function() FindFirstOf("BPH_ArchonHUD_C"):HandleAirshipUIClosed() end)
        append(clientLog, "landed: the airship screen was still there, closed (" .. closed .. ")")
    end
    -- F6 after a death or a kill: the results screen, which would send you back to town at the end of its countdown,
    -- is closed.
    local function closeResults()
        local closed = {}
        for _, w in ipairs(FindAllOf("UserWidget") or {}) do
            local ok, name = pcall(function() return w:IsValid() and w:IsInViewport() and w:GetClass():GetFName():ToString() end)
            if ok and type(name) == "string" and name:find("^EndOfHunt") then
                if not pcall(function() w:Close(false) end) then pcall(function() w:RemoveFromParent() end) end
                closed[#closed + 1] = name
            end
        end
        if #closed > 0 then append(clientLog, "results screen closed: " .. table.concat(closed, ", ")) end
    end
    -- The player's controller and its character, or nothing. The controller is looked for once and kept: a search goes
    -- through every object of the game, and this is needed twice a second on the airship.
    local controller
    local function player()
        if not controller or not controller:IsValid() then controller = FindFirstOf("ArchonPlayerController") end
        if not controller:IsValid() or not controller.Pawn:IsValid() then return nil end
        return controller
    end
    -- F6 for the hunt server, wherever it runs: see group.lua for what this call is and why it changes nothing.
    local function sendVote()
        if not voteWanted and not answerWanted then return end
        local calls = voteWanted and 1 or 2         -- two: "I have the mod", asked for by the server
        if voteWanted then voteWanted = false else answerWanted = false end
        local ok, problem = pcall(function()
            local pc = player()
            if not pc then error("no player") end
            local ps = pc.PlayerState
            if not ps:IsValid() then error("no player state") end
            for _ = 1, calls do ps:ServerSetUserWantsToRetryMatch(ps.bUserWantsToRetryMatch == true) end
        end)
        append(clientLog, ok and (calls == 1 and "told the hunt server" or "answered the hunt server") or ("the hunt server could not be told: " .. tostring(problem)))
    end
    local ticking = false
    LoopAsync(1000, function()      -- the class comes with the first map
        if not ticking then
            ticking = pcall(function()
                RegisterHook("/Game/Blueprints/BP_PlayerCharacter.BP_PlayerCharacter_C:ReceiveTick", sendVote)
            end)
        end
        return ticking
    end)
    -- Restarted after being downed, this side still believes it is (red marker on the character, tonics refused).
    local function getUp()
        local pc = player()
        if not pc then return end
        local pawn = pc.Pawn
        local ok, downed = pcall(function() return pawn["Bleed Out State"] or pawn.BleedoutState ~= 0 end)
        if ok and downed then
            pcall(function() pawn["Cancel Bleedout"](pawn) end)
            pcall(function() pawn["Set Bleedout State"](pawn, false) end)
            append(clientLog, "character back on its feet")
        end
    end
    -- Going down swaps the healing flask of the quick bar for the revive syringe, and the game only swaps it back when
    -- someone revives you. Restarted, you are up again: the bar's slots are told. (They are looked for once and kept.)
    local slots, nextSlots, nextScan, scanAgain, seenSlots = nil, 0, 0, nil, ""
    local function healingFlaskBack(now)
        if now then slots, nextSlots, nextScan, scanAgain = nil, 0, 0, os.clock() + 4
        elseif scanAgain and os.clock() >= scanAgain then slots, nextScan, scanAgain = nil, 0, nil end
        if os.clock() < nextSlots then return end
        nextSlots = os.clock() + 1
        local pc = player()
        if not pc then return end
        local ok, downed = pcall(function() return pc.Pawn["Bleed Out State"] or pc.Pawn.BleedoutState ~= 0 end)
        if not ok or downed then return end
        -- A search goes through every object of the game (a short freeze): never on a timer.
        local stale = not slots
        if stale then
            if os.clock() < nextScan then return end
            nextScan = os.clock() + 15
            slots = {}
            for _, w in ipairs(FindAllOf("bpw_hud_quickslot_item_C") or {}) do
                if w:IsValid() and w:GetFullName():find("Transient") then slots[#slots + 1] = w end
            end
        end
        local count = 0
        for _, w in ipairs(slots) do
            pcall(function()
                -- slot 5 is the revive syringe; the function wants who revived whom
                if w:IsValid() and not w.bGetDataFromLoadout and w.QuickslotIndex == 5 then
                    w:PlayerRevived(pc.Pawn, pc.Pawn)
                    count = count + 1
                end
            end)
        end
        if count > 0 then append(clientLog, "healing flask back in the quick bar") end
        -- what the bar holds, noted when it changes (to understand a report)
        local held = {}
        for _, w in ipairs(slots) do
            pcall(function()
                if w:IsValid() then held[#held + 1] = tostring(w.QuickslotIndex) .. (w.bGetDataFromLoadout and "L" or "") end
            end)
        end
        table.sort(held)
        held = table.concat(held, " ")
        if held ~= seenSlots then seenSlots = held; append(clientLog, "quick bar slots: " .. held) end
    end
    -- The clock the game stamps your moves with starts again from zero every 4 minutes, and the server then ignores
    -- every move "older" than the last time the character was switched on (a landing): your screen is no longer
    -- followed for minutes, typically after a restart and a long stay on the airship. The clock is left running.
    local function steadyMoveClock()
        pcall(function()
            local pc = player()
            if not pc then return end
            local movement = pc.Pawn.CharacterMovement
            if not movement:IsValid() or movement.MinTimeBetweenTimeStampResets >= 100000 then return end
            movement.MinTimeBetweenTimeStampResets = 1000000.0
            append(clientLog, "movement clock: no more restarts from zero")
        end)
    end
    -- F6 leaves the character with a size of 0 on this side too (invisible), and with the weapon still drawn
    -- (IsValid first, everywhere: UE4SS crashes on a call to an object that is not there, pcall or not.)
    local function tidyCharacter()
        local pc = player()
        if not pc then return end
        pcall(function() pc.Pawn:SetActorScale3D({ X = 1.0, Y = 1.0, Z = 1.0 }) end)
        pcall(function() pc.Pawn:TrySheatheWeapon(false) end)
        getUp()
    end
    -- On the airship the view comes from the airship's own camera. Only when it is still on the character is it
    -- moved there: the equipment screen has a camera of its own.
    local lobbyCamera
    local function airshipCamera()
        pcall(function()
            local pc = player()
            if not pc then return end
            local viewed = pc.PlayerCameraManager.ViewTarget.Target
            if not viewed:IsValid() or viewed:GetFName():ToString() ~= pc.Pawn:GetFName():ToString() then return end
            if not lobbyCamera or not lobbyCamera:IsValid() then
                for _, camera in ipairs(FindAllOf("CameraActor") or {}) do
                    if camera:IsValid() and camera:GetFName():ToString() == "airship_lobby_camera" then lobbyCamera = camera end
                end
            end
            if lobbyCamera and lobbyCamera:IsValid() then pc:SetViewTargetWithBlend(lobbyCamera, 0.0, 0, 0.0, false) end
        end)
    end
    -- After a restart the head stays turned on the airship, aiming where the camera looked on the island: the
    -- character's "look at" is switched off there, as it is at a first departure, and on again once landed (the game
    -- does not do it by itself). A property, no function call.
    local lookOff = false
    local function setLookAt(on)
        local pc = player()
        if not pc then return end
        if pcall(function() pc.Pawn.bLookAtEnabled = on end) then lookOff = not on end
    end
    -- The ring of stars above a behemoth close to being stunned is an object of its own, which the game leaves
    -- behind when the behemoth is removed.
    local function removeCrowns()
        local gone = 0
        for _, a in ipairs(FindAllOf("stagger_behemoth_telegraph_bp_C") or {}) do
            pcall(function()
                if not a:IsValid() or a:GetFName():ToString():find("Default__") then return end
                a:SetActorHiddenInGame(true)
                a:K2_DestroyActor()
                gone = gone + 1
            end)
        end
        if gone > 0 then append(clientLog, "stun crown removed: " .. gone) end
    end
    -- "restarted" = the same hunt left the airship, then came back to it
    local leftFrom, restartedIn, aboard
    local nextReopen = 0
    local ok, err = pcall(RegisterHook, "/Script/Archon.ArchonGameState:MulticastUpdateAirshipState",
        function(context, inAirship, countdownStarted, secondsLeft)
            local done, problem = pcall(timed, clientLog, "airship update", function()
                -- gauntlets and escalations have an airship too: only the game state of a trial counts
                local hunt = context:get():GetFullName()
                if not hunt:match("^%S+"):lower():find("arena") then return end
                if inAirship:get() then
                    if leftFrom == hunt then
                        restartedIn = hunt
                        aboard = aboard or os.clock()
                        -- only as it opens: this comes twice a second, and a search freezes the game for a moment.
                        -- So once a second at first, then not at all.
                        if os.clock() - aboard < 8 and os.clock() >= nextReopen then
                            nextReopen = os.clock() + 1
                            reopenUnlinkedScreen()
                        end
                        tidyCharacter()
                        airshipCamera()
                    end
                else
                    aboard = nil
                    leftFrom = hunt
                    if restartedIn ~= hunt then return end
                    if secondsLeft:get() < 0 then       -- "you have landed", from the server
                        closeLeftOverScreen()
                        steadyMoveClock()
                        if lookOff then setLookAt(true) end
                        healingFlaskBack(true)
                    else                               -- the departure, a moment before the cinematic
                        tidyCharacter()
                    end
                end
            end)
            if not done then append(clientLog, "departure check failed: " .. tostring(problem)) end
        end)
    -- What the server says (console messages, which the game does not show): "still on the airship after a restart",
    -- "a results screen is up", and "the arrival cinematic is playing".
    -- Effects of the attempt given up, on the player's side only. Those that live on their own are removed. Those
    -- still lit on or around you on the airship (such as the weapon glowing with its unique effect) are switched off;
    -- the lantern's and the airship's own are kept. Both are noted, to understand a report.
    local function sweepEffects(kind)
        local pc = player()
        local here = pc and pc.Pawn:K2_GetActorLocation()
        local removed, switchedOff = {}, {}
        for _, c in ipairs(FindAllOf(kind) or {}) do
            pcall(function()
                if not c:IsValid() or not c:IsActive() then return end
                local asset = kind == "NiagaraComponent" and c.Asset or c.Template
                local name = asset:IsValid() and asset:GetFName():ToString() or "?"
                local low = name:lower()
                if low:find("weather") or low:find("cine") or low:find("pollen") or low:find("atmos")
                    or low:find("lobby") or low:find("lantern") then return end
                local owner = c:GetOwner()
                local class = owner:IsValid() and owner:GetClass():GetFName():ToString() or ""
                if class == "" or class:find("WorldSettings") then
                    c:K2_DestroyComponent(c)
                    removed[#removed + 1] = name
                    return
                end
                -- only things made during the game (such a number in their name), never the scenery
                if not here or not owner:GetFName():ToString():find("_214%d%d%d%d%d%d%d$") then return end
                local at = c:K2_GetComponentLocation()
                if (at.X - here.X) ^ 2 + (at.Y - here.Y) ^ 2 + (at.Z - here.Z) ^ 2 > 350 ^ 2 then return end
                c:Deactivate()
                switchedOff[#switchedOff + 1] = class .. ":" .. name
            end)
        end
        if #removed > 0 then append(clientLog, "effects removed: " .. table.concat(removed, ", ")) end
        if #switchedOff > 0 then append(clientLog, "switched off near you: " .. table.concat(switchedOff, ", ")) end
    end
    -- The clean-up on the airship, one search per update (twice a second): all at once it froze the screen for a
    -- moment. A second pass, a little later, catches what appeared late.
    local function particles() sweepEffects("ParticleSystemComponent") end
    local function niagara() sweepEffects("NiagaraComponent") end
    local chores = { particles, niagara, removeCrowns, function() healingFlaskBack(true) end,
        particles, niagara, removeCrowns }
    local lastAboard, cameAboard, done = nil, 0, 0
    local function sweepAboard()
        local now = os.clock()
        if not lastAboard or now - lastAboard > 5 then cameAboard, done = now, 0 end
        lastAboard = now
        if done >= #chores or (done == 4 and now - cameAboard < 2.5) then return end
        done = done + 1
        chores[done]()
    end
    -- Sounds started by the attempt given up go on playing after the restart, over the new ones (the defeat music,
    -- the previous music track): those posted on these objects are stopped.
    local function hush(actors)
        local sound = StaticFindObject("/Script/AkAudio.Default__AkGameplayStatics")
        if not sound or not sound:IsValid() then return end
        for _, a in ipairs(actors) do
            pcall(function() if a:IsValid() then sound:StopActor(a) end end)
        end
    end
    local function hushInterface()
        local pc = player()
        if not pc then return end
        local hud
        pcall(function() hud = pc.MyHUD end)
        hush(hud and { pc, hud } or { pc })
    end
    -- the music players but the newest (the server removes them a moment later)
    local function hushOldMusic()
        local players = {}
        for _, m in ipairs(FindAllOf("BP_MusicSystem_C") or {}) do
            pcall(function()
                -- one already removed stays listed for a while, with an age of 0: it must not pass for the newest
                local removed = false
                pcall(function() removed = m:HasAnyInternalFlags(EInternalObjectFlags.PendingKill) end)
                if m:IsValid() and not removed and not m:GetFName():ToString():find("Default__") then
                    players[#players + 1] = { actor = m, age = m:GetGameTimeSinceCreation() }
                end
            end)
        end
        table.sort(players, function(a, b) return a.age < b.age end)
        local old = {}
        for i = 2, #players do old[#old + 1] = players[i].actor end
        hush(old)
    end
    -- After F4 the arrival cinematic is played many times faster: it is over at once, and ends the way it would have
    -- (the server sees it end). It is two sequences one after the other, so this is asked until it is over.
    local SKIP_RATE = 30.0
    local scene, sceneAt = nil, -10      -- kept while asked: a search goes through every object of the game
    local function rushArrival()
        if not scene or os.clock() - sceneAt > 3 or not scene:IsValid() then
            scene = nil
            for _, c in ipairs(FindAllOf("dynamic_cinematic_component_bp_C") or {}) do
                pcall(function()
                    if not c:IsValid() or not c.bIsClientViewingCinematic or c.ServerPlaybackState ~= 1 then return end
                    local trigger = c:GetOwner()
                    if trigger:IsValid() and trigger:GetClass():GetFName():ToString() == "island_arrival_cinematic_trigger_bp_C"
                        and not trigger:HasAnyInternalFlags(EInternalObjectFlags.PendingKill) then scene = c end
                end)
            end
            if not scene then return end
            append(clientLog, "arrival cinematic: run through")
        end
        sceneAt = os.clock()
        pcall(function()
            local current = scene.LCurrentLevelSequencePlayer
            if current:IsValid() then current:SetPlayRate(SKIP_RATE) end
            scene.LevelSequencePlayers:ForEach(function(_, e)
                local one = e:get()
                if one:IsValid() then one:SetPlayRate(SKIP_RATE) end
            end)
        end)
    end
    -- Once it is over: the airship screen, should it still be there, and the sounds it started.
    local function afterSkip()
        closeAirshipScreens()
        if scene and scene:IsValid() then hush({ scene:GetOwner() }) end
        scene = nil
    end
    local lastResults = -10
    local okSignal, errSignal = pcall(RegisterHook, "/Script/Engine.PlayerController:ClientMessage",
        function(_, message)
            local said = ""
            local function heard()
                if said == "TrialRestartF6:airship" then
                    steadyMoveClock() setLookAt(false) getUp() sweepAboard() healingFlaskBack()
                    return
                end
                if said == "TrialRestartF6:who" then answerWanted = true return end
                if said == "TrialRestartF6:newmap" then leftFrom, restartedIn, aboard = nil, nil, nil return end
                if said == "TrialRestartF6:hud" then healingFlaskBack() return end
                if said == "TrialRestartF6:silence" then hushInterface() return end
                if said == "TrialRestartF6:oldmusic" then hushOldMusic() return end
                if said == "TrialRestartF6:skip" then rushArrival() return end
                if said == "TrialRestartF6:skipped" then afterSkip() return end
                if said == "TrialRestartF6:results" then
                    if os.clock() - lastResults >= 3 then lastResults = os.clock(); closeResults() end
                    return
                end
                if said ~= "TrialRestartF6:cinematic" then return end
                local closed = closeAirshipScreens()
                if closed > 0 then append(clientLog, "arrival cinematic: the airship screen was still there, closed") end
            end
            local done, problem = pcall(function()
                said = message:get():ToString()
                if said:find("^TrialRestartF6:") then timed(clientLog, said:sub(16), heard) end
            end)
            if not done then append(clientLog, "cinematic signal failed: " .. tostring(problem)) end
        end)
    append(clientLog, "game side ready (F6)" .. (ok and "" or (", departure hook FAILED " .. tostring(err)))
        .. (okSignal and "" or (", cinematic hook FAILED " .. tostring(errSignal))))
    return
end

local logFile = root .. "server_" .. (os.getenv("D1147_PORT") or "0") .. ".log"
trimLog(logFile)
local function log(text) append(logFile, text) end

local state = { log = log, seen = readFile(requestFile), nextPoll = 0, presses = {} }
local keyAt, keySkip, lastAsked
local logic, group
local function loadLogic()
    local ok, result = pcall(dofile, here .. "logic.lua")
    if ok then logic = result else log("logic.lua does not load: " .. tostring(result)) end
    ok, result = pcall(dofile, here .. "group.lua")
    if ok then group = result else log("group.lua does not load: " .. tostring(result)) end
end
loadLogic()

-- A press counts once, and only if it is recent (a spare server must not act on an old one later).
local function f6Asked(now)
    local how, skip
    local request = readFile(requestFile)
    if request ~= "" and request ~= state.seen then
        state.seen = request
        if os.time() - (tonumber(request:match("%d+")) or 0) <= 3 then
            how, skip = "request from the game", request:find("skip") ~= nil
        end
    end
    if keyAt then
        if now - keyAt <= 2 then how, skip = "keyboard", keySkip end
        keyAt = nil
    end
    if not how or (lastAsked and now - lastAsked < 3) then return false end
    lastAsked = now
    state.skipAsked = skip
    log((skip and "F4" or "F6") .. " received (" .. how .. ")")
    return true
end

-- Says every 3 seconds that a Slayer is on this server: keepopen1147.js in the launcher's backend keeps the server open for it.
local playersFile, playersNext = root .. "players_" .. (os.getenv("D1147_PORT") or "0") .. ".txt", 0
local function somebodyHere()
    local now = os.clock()
    if now < playersNext then return end
    playersNext = now + 3
    local f = io.open(playersFile, "w")
    if f then f:write(tostring(os.time())); f:close() end
end

-- Lua only runs safely on the game thread inside a hooked call: these two arrive from the player all the time.
local function onCall(source, context)
    pcall(somebodyHere)
    local now = os.clock()
    if now < state.nextPoll then return end
    state.nextPoll = now + 0.2
    local asked = f6Asked(now)
    if asked then loadLogic() end
    if not logic then return end
    timed(logFile, asked and "F6" or "server step", function()
        if group then
            local fine, ours = pcall(group.tick, state, context:get(), source, asked)
            if not fine then log("group error: " .. tostring(ours)) elseif ours then return end
        end
        local ok, err = pcall(logic.tick, state, context:get(), source, asked)
        if not ok then log("error: " .. tostring(err)) end
    end)
end

local hooked = {}
local function hook(path, source)
    local ok, err = pcall(RegisterHook, path, function(context) onCall(source, context) end)
    hooked[#hooked + 1] = source .. (ok and " ok" or (" FAILED " .. tostring(err)))
end
hook("/Script/Engine.PlayerController:ServerUpdateCamera", "camera")
hook("/Script/Engine.Character:ServerMovePacked", "move")
-- a press of F6 from any player of the group: the call that asks for the value it already has (group.lua)
local voteOk, voteErr = pcall(RegisterHook, "/Script/Archon.ArchonPlayerState:ServerSetUserWantsToRetryMatch", function(context, wanted)
    pcall(function()
        local ps = context:get()
        if wanted:get() ~= ps.bUserWantsToRetryMatch then return end        -- the results screen's own Retry
        local id, now, last = ps:GetAddress(), os.clock(), nil
        for _, one in ipairs(state.presses) do if one.id == id and not one.answer and now - one.at < 0.1 then last = one end end
        if last then last.answer = true
        elseif #state.presses < 40 then state.presses[#state.presses + 1] = { id = id, at = now } end
    end)
end)
local stepping = false
LoopAsync(1000, function()      -- the class comes with the first map
    if not stepping then
        stepping = pcall(function()
            RegisterHook("/Game/Blueprints/BP_PlayerCharacter.BP_PlayerCharacter_C:ReceiveTick", function(context)
                pcall(somebodyHere)
                if not group then return end
                local ok, err = pcall(function() group.step(state, state.travel and context:get():GetAddress()) end)
                if not ok then state.travel, state.goAt = nil, nil log("group error: " .. tostring(err)) end
            end)
        end)
        if stepping then log("every frame: ok") end
    end
    return stepping
end)
hooked[#hooked + 1] = "vote" .. (voteOk and " ok" or (" FAILED " .. tostring(voteErr)))
local keyOk = pcall(RegisterKeyBind, Key.F6, function() keyAt, keySkip = os.clock(), false end)
keyOk = pcall(RegisterKeyBind, Key.F4, function() keyAt, keySkip = os.clock(), true end) and keyOk
log("server side loaded; hooks: " .. table.concat(hooked, ", ") .. "; keyboard: " .. (keyOk and "ok" or "FAILED"))
