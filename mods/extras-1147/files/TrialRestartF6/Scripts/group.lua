-- Restart in a group (trials and gauntlets), and in a gauntlet played alone. Written for the Mods tab of the Dauntless mods.
-- Someone presses F6, everyone who has this mod is asked in the game's own notification, and once they have all pressed F6
-- (players without the mod cannot answer: they are only told, and come along) the hunt server
-- loads its map again: the same trial or gauntlet from the start, on the same server, with everyone in it.
-- The engine normally tells the players to come along when a server loads a map again. That part is empty in this game, and
-- they only lost their connection. So the server tells them itself (ClientTravel), and is held still for a moment: by the
-- time they connect again, the old map must no longer answer.
-- (A trial played alone keeps its own restart without loading: logic.lua.)
--
-- How a press gets here: the game has a call from the player to the server for its "Retry" on the results screen,
-- ServerSetUserWantsToRetryMatch(true or false). The results screen always CHANGES the value. The mod sends the value it
-- already has: that changes nothing for the game, and is how a press of F6 is told from the results screen. The same call
-- twice in a row is the answer to "TrialRestartF6:who", with which the server finds out who has the mod.
local G = {}
local VOTE = 30             -- seconds to accept
local ANSWER = 2.5          -- seconds to find out who has the mod
local PAIR = 0.3            -- a press is looked at this much later: a second call right behind it makes it an answer
local AGAIN = 5             -- seconds after a vote that failed before the next one
local ON_HUNT, END_OF_HUNT = 2, 4
local STILL = 0.8          -- seconds the server is held still while the players' games let go of it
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

-- who still has to accept, how many have, and how many are asked at all
local function missing(vote, list)
    local names, count = {}, 0
    for _, p in ipairs(list) do
        if vote.yes[p.id] then count = count + 1 elseif vote.has[p.id] then names[#names + 1] = p.name end
    end
    return names, count, count + #names
end

local function ask(state, vote, list)
    local names, count, asked = missing(vote, list)
    local left = math.max(3, math.floor(vote.till - os.clock()))
    for _, p in ipairs(list) do
        if vote.yes[p.id] then
            tell(state, p, "Restart: " .. count .. " of " .. asked .. " accepted", "Waiting for " .. table.concat(names, ", "), 5.0)
        elseif vote.has[p.id] then
            tell(state, p, vote.by .. " wants to restart", "Press F6 to accept (" .. left .. " seconds). Do nothing to keep playing.", 10.0)
        elseif not vote.told[p.id] then
            vote.told[p.id] = true
            tell(state, p, vote.by .. " wants to restart", "The players with Trials and Gauntlet Reset decide.", 6.0)
        end
    end
    state.log("group: " .. count .. " of " .. asked .. " accepted, " .. (#list - asked) .. " without the mod")
end

local function agreed(state, list, now)
    state.vote = nil
    state.goAt = now + 1.5
    for _, p in ipairs(list) do
        if #list > 1 then tell(state, p, "Restarting now", "The hunt starts again for everyone.", 4.0) end
        get(function() p.pc:ClientMessage("TrialRestartF6:newmap", FName("Event"), 0.0); return true end)
    end
end

local function go(state, kind, gm, now)
    state.log("group: loading the " .. kind .. " again")
    local ok, problem = pcall(function() gm:RestartGame() end)
    if not ok then state.log("group: RestartGame failed: " .. tostring(problem)) state.goAt = nil return end
    -- everything noted about the attempt given up goes: the new one is a first arrival
    for key in pairs(state) do
        if key ~= "log" and key ~= "seen" and key ~= "nextPoll" and key ~= "presses" and key ~= "beat" then state[key] = nil end
    end
    state.presses = {}
    state.leaving = now
end

-- First half: everyone's game is told to connect again. That is sent at the end of this frame.
local function callAlong(state, kind, gm, list, now)
    if not state.beat or now - state.beat > 0.5 then        -- without it the second half would never come
        state.log("group: no restart, the server's frames are not seen")
        state.goAt = nil
        return
    end
    for i, p in ipairs(list) do
        -- "?Restart": the address they are connected to, once more. 2: relative to it.
        local ok, problem = pcall(function() p.pc:ClientTravel("?Restart", 2, false, { A = 0, B = 0, C = 0, D = 0 }) end)
        if not ok then
            state.log("group: a player could not be told to come along: " .. tostring(problem))
            if i == 1 then state.goAt = nil return end      -- nobody has left yet: rather no restart than a lost connection
        end
    end
    state.log("group: " .. #list .. " player(s) told to connect again")
    state.travel = { kind = kind, gm = gm, ticks = {} }
end

-- Second half, in the very next frame. Called by main.lua each time a Slayer ticks. It may not be later: a fast game is
-- back within two frames, its Slayer is gone by then, and the old map crashes when it connects there.
-- The first tick of a Slayer still belongs to the frame of the first half, the second one is the next frame.
function G.step(state, id)
    state.beat = os.clock()
    local t = state.travel
    if not t then return end
    t.ticks[id] = (t.ticks[id] or 0) + 1
    if t.ticks[id] < 2 then return end
    state.travel = nil
    local till = os.clock() + STILL
    while os.clock() < till do end
    if not valid(t.gm) then state.log("group: the map is already gone") state.goAt = nil return end
    go(state, t.kind, t.gm, os.clock())
end

-- true: this is ours, logic.lua leaves it alone. asked: F6 on this PC (the host's).
function G.tick(state, context, source, asked)
    local presses, answers, waiting = {}, {}, {}
    for _, one in ipairs(state.presses) do
        if os.clock() - one.at < PAIR then waiting[#waiting + 1] = one
        elseif one.answer then answers[#answers + 1] = one.id
        else presses[#presses + 1] = one.id end
    end
    if state.travel then return true end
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
    if not asked and #presses == 0 and not state.vote and not state.goAt then
        state.presses = waiting
        return false
    end
    state.presses = waiting

    local now = os.clock()
    local kind, gm, gs = place(context)
    if not kind then
        state.vote, state.goAt = nil, nil
        return false
    end
    if state.goAt then
        if now >= state.goAt then callAlong(state, kind, gm, players(), now) end
        return true
    end
    local vote = state.vote
    if vote then for _, id in ipairs(answers) do vote.has[id] = true end end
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
            vote = { yes = {}, has = {}, told = {}, by = pressed[1].name, till = now + VOTE, count = 0, askAt = now + ANSWER }
            state.vote = vote
            state.log("group: " .. #list .. " players, a restart of the " .. kind .. " is asked for")
            for _, p in ipairs(list) do
                get(function() p.pc:ClientMessage("TrialRestartF6:who", FName("Event"), 0.0); return true end)
            end
        end
        for _, p in ipairs(pressed) do vote.yes[p.id], vote.has[p.id] = true, true end
    end
    if not vote then return kind == "gauntlet" or asked end

    local names, count, known = missing(vote, list)         -- someone may have left meanwhile
    if known < #list and now < vote.askAt then              -- not everyone has answered yet
        vote.nextLook = now + 0.5
        return true
    end
    vote.nextLook = now + 2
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
