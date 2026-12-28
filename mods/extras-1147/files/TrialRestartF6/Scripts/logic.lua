-- Server-side reset of a running trial. Reloaded at each F6, so it can be changed without restarting.
-- Changed for the Mods tab of the Dauntless mods: a shield left from the attempt given up is taken away (Trial Shield
-- gives its own again), and gauntlets are left alone.
local AIRSHIP, ON_HUNT, END_OF_HUNT = 1, 2, 4        -- EArchonInProgressGameSubState
local ARENA_NOT_STARTED, ARENA_READY, ARENA_STARTED = 1, 2, 3     -- EArenaGameModeState (4 won, 5 lost)
local DEATH_WATCH = 15      -- seconds after a restart during which a death still on its way is undone
local LOST_DELAY, WON_DELAY = 4, 15     -- seconds left to the game to end a match before it is done here
local RESULTS_WATCH = 15    -- seconds during which the player's side is asked to close a results screen

local M = {}

local function valid(o) return o ~= nil and o:IsValid() end

local function get(fn, fallback)
    local ok, result = pcall(fn)
    if ok and result ~= nil then return result end
    return fallback
end

local function step(log, label, fn)
    local ok, result = pcall(fn)
    log("  " .. label .. (ok and (" -> " .. tostring(result)) or (" FAILED: " .. tostring(result))))
end

-- Without the corrected UE4SS (picker.cjs puts it in place) every call to a game function silently does nothing.
local function callsWork()
    return get(function() return StaticFindObject("/Script/Engine.Default__KismetMathLibrary"):Add_IntInt(2, 3) end) == 5
end

local function world(state, context)
    -- The level's own game mode, straight from the player's controller. Searching for it goes through every object of
    -- the game (a short freeze): where there is none to find, such as in town, that froze five times a second.
    if context then
        get(function()
            local here = context:GetWorld()
            state.gm, state.gs = here.AuthorityGameMode, here.GameState
            return true
        end)
    end
    if not valid(state.gm) or not valid(state.gs) then return nil end
    if not state.gm:GetFullName():find("IslandArena") then return nil end
    -- a gauntlet has a game state of its own, without the clock and the stars of a trial
    if get(function() return state.gs:GetFullName():match("^%S+"):lower():find("gauntlet") end) then return nil end
    if not valid(get(function() return state.gs.arena_gamestate_bpc end)) then return nil end
    return state.gm, state.gs
end

local function behemoths(gm)
    local list = {}
    get(function()
        gm.SpawnedBehemoths:ForEach(function(_, element)
            local b = element:get()
            if valid(b) then list[#list + 1] = b end
        end)
        return true
    end)
    return list
end

local function snapshot(gm, gs, pc)
    local arena = gs.arena_gamestate_bpc
    local pawn = get(function() return pc.Pawn end)
    local ps = get(function() return pc.PlayerState end)
    local function flag(name) return tostring(get(function() return ps[name] end, "?")) end
    return table.concat({
        "substate=" .. tostring(get(function() return gs.InProgressGameSubState end, "?")),
        "airship=" .. tostring(get(function() return gs.IsInPreMatchAirship end, "?")),
        "countdown=" .. tostring(get(function() return gs.IsAirshipCountdownStarted end, "?")),
        "arena=" .. tostring(get(function() return arena.CurrentState end, "?")),
        "behemoths=" .. #behemoths(gm),
        "pawn=" .. (valid(pawn) and pawn:GetFName():ToString() or "none"),
        "ready=" .. flag("bReadyToStartGame") .. "/" .. flag("ReadyForMission"),
    }, " ")
end

-- position and health, for the lines that need them
local function details(gm, pc)
    local text = get(function()
        local v = pc.Pawn:K2_GetActorLocation()
        return string.format("at %.0f %.0f %.0f", v.X, v.Y, v.Z)
    end, "at ?")
    text = text .. get(function() return string.format(" hp=%.0f/%.0f", pc.Pawn:GetHealth(), pc.Pawn:GetMaxHealth()) end, " hp=?")
    for _, b in ipairs(behemoths(gm)) do
        text = text .. get(function() return string.format(" boss=%.0f/%.0f", b:GetCurrentHealth(), b:GetMaxHealth()) end, " boss=?")
    end
    return text
end

local function resetArena(state, gs)
    local arena = gs.arena_gamestate_bpc
    if get(function() return arena.CurrentState end) ~= ARENA_NOT_STARTED then
        step(state.log, "arena state to not started", function() return arena:AuthTrySetState(ARENA_NOT_STARTED) end)
    end
    if get(function() return arena.CurrentState end) ~= ARENA_NOT_STARTED then
        step(state.log, "arena state forced", function() arena.CurrentState = ARENA_NOT_STARTED; return arena.CurrentState end)
    end
    step(state.log, "timer and stars to 0", function()
        arena:AuthSetElapsedArenaTime(0.0)
        arena:AuthSetNumStars(0); arena:AuthSetNumBreaks(0); arena:AuthSetNumStaggers(0)
        return arena.ElapsedArenaTime
    end)
end

-- Potions are counted on the player's loadout, which a restart keeps: the highest count seen for each one
-- (what the trial started with) is put back.
local function eachSupply(pc, fn)
    get(function()
        pc.LOADOUT.QuickItemsRuntimeData:ForEach(function(_, element)
            local item = element:get()
            fn(item.ItemId:ToString(), item)
        end)
        return true
    end)
end

local function noteSupplies(state, pc)
    state.supplies = state.supplies or {}
    local seen = {}
    eachSupply(pc, function(id, item)
        local count = item.AmountRemaining
        seen[#seen + 1] = id .. "=" .. count
        if not state.supplies[id] or count > state.supplies[id] then state.supplies[id] = count end
    end)
    local text = table.concat(seen, " ")
    if text ~= state.suppliesText then
        state.suppliesText = text
        state.log("potions: " .. text)
    end
end

local function restoreSupplies(state, pc)
    local restored = {}
    eachSupply(pc, function(id, item)
        local full = state.supplies and state.supplies[id]
        -- revive charges are left alone: the trial itself sets them to 0 a few seconds after the arrival
        if full and item.AmountRemaining < full and not id:find("REVIVE") then
            item.AmountRemaining = full
            restored[#restored + 1] = id .. "=" .. full
        end
    end)
    return #restored > 0 and table.concat(restored, ", ") or "nothing was used"
end

-- What is active on the character, per kind of effect: how many stacks, and the class to remove it with.
local function effects(pawn)
    local found = {}
    get(function()
        pawn.AbilitySystemComponent.ActiveGameplayEffects.GameplayEffects_Internal:ForEach(function(_, element)
            local spec = element:get().Spec
            local class = spec.Def:GetClass()
            local name = class:GetFName():ToString()
            local one = found[name] or { class = class, stacks = 0 }
            one.stacks = one.stacks + spec.StackCount
            found[name] = one
        end)
        return true
    end)
    return found
end

-- The character keeps its effects through a restart, and arriving adds some of the equipment's bonuses a second time
-- (a potion drunk before would stay too). So what it has on the airship is noted before the first departure, and
-- whatever goes beyond that can be removed. Not the trial's own effect: the arena gives that one, not the character.
local function trimEffects(state, pawn)
    if not state.airshipEffects then return "nothing to compare with" end
    local removed = 0
    for name, one in pairs(effects(pawn)) do
        local before = state.airshipEffects[name]
        local excess = one.stacks - (before and before.stacks or 0)
        if excess > 0 and name ~= "GameplayEffect" and not name:find("^trials_") then
            pawn.AbilitySystemComponent:RemoveActiveGameplayEffectBySourceEffect(one.class, nil, before and excess or -1)
            removed = removed + 1
        end
    end
    return removed .. " kinds removed"
end

local function mine(component, pawn)
    local owner = component:GetOwner()
    for _ = 1, 3 do                                 -- the component sits on the character or on something it holds
        if not owner:IsValid() then return false end
        if owner:GetFName():ToString() == pawn:GetFName():ToString() then return true end
        owner = owner:GetOwner()
    end
    return false
end

-- A tonic drunk before the restart keeps its buff running (75 seconds and more), and while it runs the game refuses to
-- let you drink another one: its key does nothing. Permanent bonuses have no duration; only the timed ones go.
local function clearTimedBuffs(pawn)
    local removed = {}
    for _, component in ipairs(get(function() return FindAllOf("ArchonBuffableComponent") end, {})) do
        if get(function() return component:IsValid() and mine(component, pawn) end) then
            local buffs = {}
            get(function()
                local all = component:GetAllBuffs()
                local function add(buff)
                    -- not the weapon's special: it ends by itself, and torn off it can leave its look on the weapon
                    if get(function()
                        return buff:IsValid() and buff.MaxDuration > 0 and not buff:GetClass():GetFName():ToString():find("_special_")
                    end) then buffs[#buffs + 1] = buff end
                end
                if type(all) == "userdata" then all:ForEach(function(_, element) add(element:get()) end)
                else
                    for _, element in ipairs(all) do
                        add(type(element) == "userdata" and element.get and element:get() or element)
                    end
                end
                return true
            end)
            for _, buff in ipairs(buffs) do
                local name = get(function() return buff:GetClass():GetFName():ToString():gsub("_C$", "") end, "?")
                if pcall(function() component:RemoveBuff(buff) end) then removed[#removed + 1] = name end
            end
        end
    end
    return #removed > 0 and table.concat(removed, ", ") or "none"
end

-- A shield lasts up to a minute, longer than a quick restart takes (F4): what is left of the last attempt goes, with the
-- game's own function for it. Only on the way to the airship: Trial Shield gives its
-- own the moment you land, and that one must stay.
local function removeShields(pawn)
    local removed = 0
    for _, component in ipairs(get(function() return FindAllOf("shieldable_bpc_C") end, {})) do
        if get(function() return component:IsValid() and mine(component, pawn) end) then
            for index = get(function() return component.ShieldData:GetArrayNum() end, 0) - 1, 0, -1 do
                if get(function()
                    component:InternalRemoveShieldByIndex(index, { TagName = FName("None") }, true)
                    return true
                end) then removed = removed + 1 end
            end
        end
    end
    return removed
end

-- The shield you have and how much the equipment strengthens new ones, for the log (to understand a report).
local function shieldNow(pawn)
    local shield, gain = "?", "?"
    get(function()
        pawn.AbilitySystemComponent.SpawnedAttributes:ForEach(function(_, element)
            local set = element:get()
            if set:GetClass():GetFName():ToString() == "ArchonHealthAttributeSet" then
                shield = get(function() return string.format("%.0f", set.CurrentShield) end, shield)
                gain = get(function() return string.format("%.2f", set.IncomingShieldMultiplier) end, gain)
            end
        end)
        return true
    end)
    return shield .. ", gains x" .. gain
end

-- Full health and stamina. The game's own "restore health" only trims what is above the maximum, so the values are
-- written.
local function fullHealth(pawn)
    -- through the game's own healing first: writing the value alone changes what is shown, not what the game builds
    -- on, and the next thing touching health (hitting the behemoth) brought back the fifth left by a revive
    for _, c in ipairs(get(function() return FindAllOf("ArchonHealableComponent") end, {})) do
        if get(function() return c:IsValid() and mine(c, pawn) end) then
            get(function()
                pawn.AbilitySystemComponent.SpawnedAttributes:ForEach(function(_, element)
                    local set = element:get()
                    if set:GetClass():GetFName():ToString() == "ArchonHealthAttributeSet" then set.CurrentHealth = 1.0 end
                end)
                c:Heal(pawn, pawn, pawn:GetMaxHealth())
                return true
            end)
        end
    end
    get(function()
        pawn.AbilitySystemComponent.SpawnedAttributes:ForEach(function(_, element)
            local set = element:get()
            if set:GetClass():GetFName():ToString() == "ArchonHealthAttributeSet" then
                set.CurrentHealth = pawn:GetMaxHealth()
                set.Stamina = set.MaxStamina
            end
        end)
        return true
    end)
end

-- How charged the lantern is, both uses.
local function lanternCharge(pawn)
    return get(function()
        local lantern = pawn.Lantern
        if not lantern:IsValid() then return nil end
        local p, s = {}, {}
        lantern:GetPrimaryChargePercent(p); lantern:GetSecondaryChargePercent(s)
        return { p.ChargePercent, s.ChargePercent }
    end)
end

-- The gauge of the omnicell's ability (V), "PlayerRole" for the game. Only a new hunt empties it: left alone, it stays
-- charged through a restart. Back to what it was at your first landing (empty, if that was not seen).
local function omnicellCharge(pawn)
    return get(function()
        local omnicell = pawn.PlayerRole
        if not omnicell:IsValid() then return nil end
        return omnicell:GetCurrentAbilityCharge()
    end)
end
local function omnicellBack(pawn, start)
    get(function()
        local omnicell = pawn.PlayerRole
        if not omnicell:IsValid() then return true end
        omnicell:ClearAbilityCharge()
        if start and start > 0 then omnicell:AddAbilityCharge(start) end
        return true
    end)
end

-- The weapon's gauge before it was ever used, noted at the first landing with that weapon: guns start loaded, but
-- chain blades start with one charge of four (filled up, their strongest attack was ready from the start).
local function noteAmmo(state, pawn)
    local start = state.lanternStart
    if not start then return end
    start.ammo = start.ammo or {}
    for _, component in ipairs(get(function() return FindAllOf("ArchonAmmoComponent") end, {})) do
        if get(function() return component:IsValid() and mine(component, pawn) end) then
            local class = get(function() return component:GetOwner():GetClass():GetFName():ToString() end)
            if class and not start.ammo[class] then
                start.ammo[class] = get(function() return component:GetCurrentAmmoCount() end)
                state.log("  weapon gauge at its first landing: " .. class .. " " .. tostring(start.ammo[class]))
            end
        end
    end
end

-- A set of values of the character, by the name of its class.
local function attributes(pawn, name)
    local found
    get(function()
        pawn.AbilitySystemComponent.SpawnedAttributes:ForEach(function(_, element)
            local set = element:get()
            if set:GetClass():GetFName():ToString() == name then found = set end
        end)
        return true
    end)
    return found
end

-- What the weapons build up in a fight is kept by a restart: the meter (one and the same value for sword, axe, chain
-- blades and war pike), the sword's stored charges, the time left on the axe's level (the level itself is a buff, gone
-- with clearTimedBuffs) and the strikers' combo marks. The game keeps the first and third as plain numbers, like health.
local function emptyMeters(pawn)
    local done = {}
    local function zero(set, value, label)
        local before = set and get(function() return set[value] + 0.0 end, 0) or 0
        if before > 0 and pcall(function() set[value] = 0.0 end) then
            done[#done + 1] = string.format("%s %.0f -> %.0f", label, before, get(function() return set[value] + 0.0 end, -1))
        end
    end
    zero(attributes(pawn, "ArchonDamageAttributeSet"), "Determination", "meter")
    zero(attributes(pawn, "ArchonAxeAttributeSet"), "DeterminationMeter", "axe level time")
    local weapon = get(function() return pawn:GetWeapon() end)
    if get(function() return weapon:IsValid() end) then
        local charges = get(function() return weapon.CurrentSwordcharges end)
        if math.type(charges) == "integer" then
            local part = get(function() return weapon.SwordchargeFillPercent + 0.0 end, 0)
            if charges > 0 and pcall(function() weapon:RemoveSwordcharges(charges) end) then
                done[#done + 1] = "sword charges " .. charges
            end
            if part > 0 then get(function() weapon:AddPercentPipFill(-part) end) end
        end
        if type(get(function() return weapon.TimeToFlush end)) == "number"
            and get(function() return weapon.Specs:GetArrayNum() end, 0) > 0
            and pcall(function() weapon:FlushSpecs() end) then
            done[#done + 1] = "strikers' marks"
        end
    end
    return #done > 0 and table.concat(done, ", ") or "already empty"
end

-- Full health and stamina; the weapon's gauge and the lantern as they were at your first landing (start). Filling the
-- lantern instead lit it up as "fully charged" from the airship on.
local function refill(pawn, start)
    fullHealth(pawn)
    omnicellBack(pawn, start and start.omnicell)
    for _, component in ipairs(get(function() return FindAllOf("ArchonAmmoComponent") end, {})) do
        if get(function() return component:IsValid() and mine(component, pawn) end) then
            get(function()
                local weapon = component:GetOwner()
                local atStart = start.ammo[weapon:GetClass():GetFName():ToString()]
                -- the hammer arrives fully loaded with ordinary ammunition (not aethercharged): so again after a restart
                if type(weapon.EmpoweredAmmoScale) == "number" then atStart = component.MaxAmmoCount end
                if atStart then component:SetAmmo(atStart) end
                return true
            end)
            -- ammunition loaded strengthened (the hammer's, after a well-timed reload) would stay so: its normal
            -- strength again, and no shell left primed. Only for what is loaded: the list of strengths must be as long as
            -- the ammunition. The war pike starts empty and its gauge is drawn from that list: with all three filled in
            -- it showed three shots that were not there, and could not be fired.
            get(function()
                local normal = component.StartingAmmoScale
                if not normal or normal <= 0 then normal = 1.0 end
                for index = 0, component:GetCurrentAmmoCount() - 1 do component:AuthSetAmmoIndexMeterScale(normal, index) end
                return true
            end)
            get(function() component:ClampMeterScaleToAmmo(); return true end)
            get(function()
                local weapon = component:GetOwner()
                if weapon.HasPrimedAmmoShell == true then weapon:RemovePrimedAmmoShell() end
                return true
            end)
        end
    end
    get(function()
        local lantern = pawn.Lantern
        if not lantern:IsValid() then return true end
        local now = lanternCharge(pawn)
        if start and now then
            lantern:AddPrimaryCharge(start[1] - now[1])
            lantern:AddSecondaryCharge(start[2] - now[2])
        end
        return true
    end)
    return get(function() return string.format("%.0f/%.0f", pawn:GetHealth(), pawn:GetMaxHealth()) end, "?")
end

-- Is the weapon's legendary ability ready to be used?
local function legendaryReady(pawn)
    for name in pairs(effects(pawn)) do
        if name:find("legendary_ability_available") then return true end
    end
    return false
end

-- Used before the restart (to get back up, say), it would stay used up: given back with the game's own refresh. Only
-- then, since the refresh flashes on the weapon. readyAtStart: as noted at your first landing.
local function legendaryBack(pawn, readyAtStart)
    local ready = legendaryReady(pawn)
    local given = 0
    for _, part in ipairs(get(function() return FindAllOf("legendary_weapon_part_base_bpc_C") end, {})) do
        if get(function() return part:IsValid() and mine(part, pawn) end) then
            local cooldown = {}
            get(function() part:GetRemainingCooldownTime(cooldown, cooldown, cooldown); return true end)
            if cooldown.bIsCooldownActive or (not ready and readyAtStart ~= false) then
                if get(function() part:Auth_RefreshLegendaryAbility(); return true end) then given = given + 1 end
            end
        end
    end
    return given > 0 and "given back" or "was not used"
end

-- Each restart, the game adds a music player and leaves the previous one: the tracks then play over each other and get
-- loud. Only the newest is kept.
local function oneMusicPlayer()
    local players = {}
    for _, m in ipairs(get(function() return FindAllOf("BP_MusicSystem_C") end, {})) do
        -- one already removed stays listed for a while, with an age of 0: it must not pass for the newest
        if get(function() return m:IsValid() and not m:GetFName():ToString():find("Default__") end)
            and not get(function() return m:HasAnyInternalFlags(EInternalObjectFlags.PendingKill) end) then
            players[#players + 1] = { actor = m, age = get(function() return m:GetGameTimeSinceCreation() end, 0) }
        end
    end
    table.sort(players, function(a, b) return a.age < b.age end)
    for i = 2, #players do get(function() players[i].actor:K2_DestroyActor(); return true end) end
    return #players > 1 and ((#players - 1) .. " old one(s) removed") or "one only"
end

-- Modifiers that go off every so often (the umbral orbs, every 55 s) wait their full time again, as at a first start.
local function restartModifierTimers()
    local count = 0
    for _, m in ipairs(get(function() return FindAllOf("base_periodic_global_effect_hunt_modifier_C") end, {})) do
        if get(function() return m:IsValid() and not m:GetFName():ToString():find("Default__") end) then
            if get(function() m:SetupTimerForNextActivation(); return true end) then count = count + 1 end
        end
    end
    return count
end

-- After a death the game waits a few seconds, then ends the trial: that wait is called off, and what it counts for the
-- character (bleeding out, rescues left) is as before.
local function forgetDeath(state, gm, pawn)
    local library = StaticFindObject("/Script/Engine.Default__KismetSystemLibrary")
    step(state.log, "death countdown called off", function()
        library:K2_ClearTimer(gm, "AllSlayersDownAndTimedOut")
        gm.AllSlayersDownAndTimerFinished = false
        if state.rescues then gm["Player Rescues Remaining"] = state.rescues end
        return "done"
    end)
    -- downed: revived as another player would do it, so that the game itself puts everything back (quick bar,
    -- health). Merely calling the bleedout off left a fifth of the health coming back later.
    if get(function() return pawn["Bleed Out State"] or pawn.BleedoutState ~= 0 end) then
        step(state.log, "revived", function()
            pawn:ReviveFromBleedOut(pawn, { TagName = FName("None") })
            return tostring(get(function() return pawn.BleedoutState end, "?"))
        end)
    end
    -- still down: the game's own way up (marker, tonic keys). The player's side does the same for itself (main.lua).
    if get(function() return pawn["Bleed Out State"] or pawn.BleedoutState ~= 0 end) then
        step(state.log, "back on your feet", function()
            pawn["Cancel Bleedout"](pawn)
            pawn["Set Bleedout State"](pawn, false)
            return "done"
        end)
    end
    for _, component in ipairs(get(function() return FindAllOf("ArchonBleedoutComponent") end, {})) do
        if get(function() return component:IsValid() and mine(component, pawn) end)
            and get(function() return component.CurrentBleedoutState end, 0) ~= 0 then
            step(state.log, "no longer bleeding out", function() component:AuthSetBleedoutState(0); return component.CurrentBleedoutState end)
        end
    end
end

-- Once a match has ended its report stays "finished", and the game then shows no results at the next death or kill.
local function unfinishMatch(state, gs)
    local report = get(function() return gs.MatchReport end)
    if not valid(report) or not get(function() return report.MatchFinished end) then return end
    step(state.log, "match not finished after all", function()
        report.MatchFinished = false
        report.Success = false
        report.Duration = 0.0
        report:ReplicateToClients()
        return "done"
    end)
end

local function allDead(list)
    for _, b in ipairs(list) do
        if get(function() return b:GetCurrentHealth() end, 1) > 0 then return false end
    end
    return #list > 0
end

-- After one match has ended and been restarted, the game can end the next one without stopping the arena's clock: the
-- chrono ran on while the behemoth lay dead. It is stopped here, at once; where the game does it, this does nothing.
local function stopClock(state, gm, gs, sub)
    local arena = gs.arena_gamestate_bpc
    if not state.restarted or get(function() return arena.CurrentState end) ~= ARENA_STARTED then
        state.clockDone = nil
        return
    end
    if state.clockDone then return end      -- tried once: the search below is too slow to repeat at every frame
    local won = allDead(behemoths(gm))
    if not won and sub ~= END_OF_HUNT and not get(function() return gm.AllSlayersDownAndTimerFinished end) then return end
    state.clockDone = true
    step(state.log, "chrono stopped", function()
        FindFirstOf("arena_mode_bpc_C"):AuthEndArena(won)
        return (won and "won" or "lost") .. ", arena " .. tostring(arena.CurrentState)
    end)
end

-- After one match has ended and been restarted, the game no longer ends the next one by itself: nothing happens when
-- you die or when the behemoth does. Its own end-of-match step is then called here, if the game has not done it in time
-- (in any restarted trial: should the game do it, this does nothing).
local function finishIfStuck(state, gm, gs)
    local arena = gs.arena_gamestate_bpc
    if not state.restarted or get(function() return arena.CurrentState end, 0) < ARENA_STARTED then
        state.killedSince, state.lostSince = nil, nil
        return
    end
    local list = behemoths(gm)
    if allDead(list) then state.killedSince = state.killedSince or os.clock() end
    if get(function() return gm.AllSlayersDownAndTimerFinished end) then state.lostSince = state.lostSince or os.clock()
    else state.lostSince = nil end

    local won
    if state.killedSince and os.clock() - state.killedSince >= WON_DELAY then won = true
    elseif state.lostSince and os.clock() - state.lostSince >= LOST_DELAY then won = false
    else return end
    state.killedSince, state.lostSince = nil, nil
    step(state.log, "the game did not end the match, done here", function()
        if arena.CurrentState == ARENA_STARTED then FindFirstOf("arena_mode_bpc_C"):AuthEndArena(won) end
        -- last value: which results screen (EndOfMatch_GameType), as the game's HUD chooses it for a trial
        gm:StartEndOfMatchCeremony(won, arena.ElapsedArenaTime, list[1], won and 1 or 2)
        return won and "won" or "lost"
    end)
end

-- Going back to the airship switches the character's "gameplay" off, and the game then loses some of its bonuses (the
-- cells) without putting them back on landing. So once landed it is switched off and on again, with everything removed
-- in between: the game applies the whole set, as at the first arrival.
local function equipmentBonuses(state, pawn)
    local here = pawn:GetTransform()
    pawn:SetGameplayActiveForPlayer(false, false, here)
    local ok, removed = pcall(trimEffects, state, pawn)
    pawn:SetGameplayActiveForPlayer(true, false, here)      -- whatever happens, not left switched off
    return ok and removed or ("not trimmed: " .. tostring(removed))
end

-- the player start the game itself uses when someone joins a trial (in the airship level)
local function airshipStart()
    for _, start in ipairs(get(function() return FindAllOf("ArchonPlayerStart") end, {})) do
        if valid(start) and start:GetFName():ToString():find("AirshipServer0") then return start end
    end
    return nil
end

-- the arrival cinematic the game mode will play (only while it is playing on the server)
local function arrivalCinematic(state)
    local c = get(function() return state.gm.bpgm_arrival_cinematic_bpc.IslandPlayerIntroCinematicTrigger.dynamic_cinematic_component_bp end)
    if valid(c) and get(function() return c.ServerPlaybackState end) == 1 then return c end
    return nil
end

-- A cinematic that has played does not play properly a second time on the player's side (camera in the sky).
-- So each restart gets a brand new one, which the player's game prepares on the airship as it did the first time.
-- In two steps: the played one goes right away, the new one comes once everyone is back on the airship.
local function cinematicTriggers()
    local list = {}
    for _, t in ipairs(get(function() return FindAllOf("island_arrival_cinematic_trigger_bp_C") end, {})) do
        if valid(t) and not t:GetFName():ToString():find("Default__") then list[#list + 1] = t end
    end
    return list
end

local function removeArrivalCinematic()
    local removed = 0
    for _, t in ipairs(cinematicTriggers()) do t:K2_DestroyActor(); removed = removed + 1 end
    return "removed " .. removed
end

local function newArrivalCinematic(gm)
    local spawner = gm.bpgm_arrival_cinematic_bpc
    spawner:SpawnCinematicTrigger()
    return valid(spawner.IslandPlayerIntroCinematicTrigger) and "there" or "missing"
end

-- The banner of the previous attempt is still planted, and would be seen during the arrival (the first time it is
-- only planted once you have landed, behind you). It is taken away. The game mode is not told: it would plant
-- another one, at the wrong place.
-- (Never read the name of an object that may be gone, such as a destroyed banner's owner: UE4SS crashes on it.)
local function removeBanners(gm)
    local removed = 0
    for _, b in ipairs(get(function() return FindAllOf("banner_base_bp_C") end, {})) do
        if valid(b) and not b:GetFName():ToString():find("Default__") and not b.IsUIBanner then
            b:K2_DestroyActor()
            removed = removed + 1
        end
    end
    gm.SpawnedBanners:Empty()
    return removed
end

-- Pylons placed during the attempt given up would still be in the arena.
local function removePylons()
    local removed = 0
    for _, p in ipairs(get(function() return FindAllOf("base_pylon_bp_C") end, {})) do
        if valid(p) and not p:GetFName():ToString():find("Default__") then
            if pcall(function() p:K2_DestroyActor() end) then removed = removed + 1 end
        end
    end
    return removed
end

-- What the behemoth left in the arena (attacks on the ground, effects) and what you placed goes with the attempt.
-- The classes removed are logged.
local function removeLeftovers(gm, pawn)
    local beasts = {}
    for _, b in ipairs(behemoths(gm)) do beasts[b:GetAddress()] = true end
    local me = valid(pawn) and pawn:GetAddress() or nil
    local removed, names = 0, {}
    for _, a in ipairs(get(function() return FindAllOf("Actor") end, {})) do
        pcall(function()
            if not a:IsValid() or beasts[a:GetAddress()] then return end
            local class = a:GetClass():GetFName():ToString():lower()
            if class:find("buff") or class:find("weapon") or class:find("banner") then return end
            local by = a.Instigator
            local address = by:IsValid() and by:GetAddress() or nil
            -- Hazards that are not the behemoth's own, such as the orbs of the "umbral instability" modifier (they
            -- leave you at 1 health): anything of that kind made during the fight and not by you. The modifier itself stays.
            local hazard = address ~= me and not class:find("global") and not class:find("modifier")
                and a:GetFName():ToString():find("_214%d%d%d%d%d%d%d$") ~= nil
                and (class:find("instability") or class:find("orb") or class:find("aoe") or class:find("proj")) ~= nil
            if not hazard then
                if not address or address == a:GetAddress() then return end
                local placed = address == me and (class:find("pylon") or class:find("turret") or class:find("trap")
                    or class:find("totem") or class:find("deploy") or class:find("projectile") or class:find("zone"))
                if not (beasts[address] or placed) then return end
            end
            a:K2_DestroyActor()
            removed = removed + 1
            names[class] = true
        end)
    end
    for _, a in ipairs(get(function() return FindAllOf("stagger_behemoth_telegraph_bp_C") end, {})) do
        if valid(a) and not a:GetFName():ToString():find("Default__") and pcall(function() a:K2_DestroyActor() end) then
            removed = removed + 1
            names["stun crown"] = true
        end
    end
    local list = {}
    for name in pairs(names) do list[#list + 1] = name end
    return removed .. " " .. table.concat(list, ", ")
end

-- The behemoth of a restarted trial appears further forward than the first one (about 1000 units): where the first one
-- of this hunt appeared is noted, and the new one is put there. The game can finish placing it after that, so it is
-- checked until you land.
local function keepBehemothPlace(state, gm, gs)
    local landed = (get(function() return gs.arena_gamestate_bpc.CurrentState end) or 0) >= ARENA_READY
    -- once you are there it moves by itself (its entrance starts as you walk in, a moment before the trial counts as
    -- started): putting it back then cut that animation
    if landed then state.placeBoss = false return end
    local list = behemoths(gm)
    if #list == 0 then return end
    local hunt = get(function() return gs.MatchmakerHuntID:ToString() end, "")
    if state.bossHunt ~= hunt then
        local spots = {}
        for i, b in ipairs(list) do
            local v, r = b:K2_GetActorLocation(), b:K2_GetActorRotation()
            spots[i] = { at = { X = v.X, Y = v.Y, Z = v.Z }, facing = { Pitch = r.Pitch, Yaw = r.Yaw, Roll = r.Roll } }
        end
        state.bossHunt, state.bossSpots, state.placeBoss = hunt, spots, false
        state.bossAge = nil
        state.log(string.format("behemoth appears at %.0f %.0f %.0f", spots[1].at.X, spots[1].at.Y, spots[1].at.Z))
    elseif state.placeBoss then
        for i, b in ipairs(list) do
            local spot = state.bossSpots[i]
            local v = spot and b:K2_GetActorLocation()
            if v and (v.X - spot.at.X) ^ 2 + (v.Y - spot.at.Y) ^ 2 > 100 ^ 2 then
                local from = string.format("%.0f %.0f", v.X, v.Y)
                step(state.log, "behemoth moved from " .. from .. " to where the first one was",
                    function() return b:K2_TeleportTo(spot.at, spot.facing) end)
            end
        end
    end
end

-- What a behemoth does when it sees you depends on how long it has been there. A restart sets you down sooner after
-- it has appeared than a first departure does: the missing seconds are made up as you land, with the whole world run
-- faster for a moment. The same for every behemoth: nothing is set monster by monster.
local CATCH_UP, CATCH_UP_LIMIT = 12.0, 6.0     -- speed of the world meanwhile; real seconds before giving up

local function behemothAge(gm)
    local b = behemoths(gm)[1]
    return b and get(function() return b:GetGameTimeSinceCreation() end)
end

local function worldSpeed(state, pc, speed)
    state.fast = speed > 1.0 or nil
    return pcall(function()
        StaticFindObject("/Script/Engine.Default__GameplayStatics"):SetGlobalTimeDilation(pc, speed)
    end)
end

-- true while it is still younger than at the first landing
local function catchingUp(state, gm, pc)
    local age = state.bossAge and behemothAge(gm)
    local missing = age and state.bossAge - age or 0
    state.catchUntil = state.catchUntil or os.clock() + CATCH_UP_LIMIT
    if missing > 0.05 and os.clock() < state.catchUntil then
        -- slower near the end, so as not to go past it; and this is looked at again at once, not 0.2 s later
        if worldSpeed(state, pc, math.max(1.0, math.min(CATCH_UP, missing * 10))) then
            state.nextPoll = 0
            return true
        end
    end
    if state.fast then worldSpeed(state, pc, 1.0) end
    state.catchUntil = nil
    if age then
        state.log(string.format("  behemoth %.1f s old as you land (first landing: %.1f)", age, state.bossAge))
    end
    return false
end

-- What the game does by itself only at the first arrival: the 30 minutes of the airship's fuel and their text at
-- the bottom of the screen. Done here when a restarted trial lands.
local ARRIVED = -7.0        -- a departure time no real announcement has: tells the player's side it has landed
local FUEL_TEXT_DELAY = 4.5 -- seconds after landing, as the first time
local function arrival(state, gm, gs, pc)
    local pawn = get(function() return pc.Pawn end)
    if state.arriving then
        if (get(function() return gs.arena_gamestate_bpc.CurrentState end) or 0) < ARENA_READY then return end
        if catchingUp(state, gm, pc) then return end      -- before the fuel and the timers are set
        state.arriving = false
        -- all at once, before anything can be used: done seconds later, it refilled the stamina, ammo and tonics
        -- you had just spent
        if valid(pawn) then
            step(state.log, "tonic buffs gone", function() return clearTimedBuffs(pawn) end)
            step(state.log, "shield as you land", function() return shieldNow(pawn) end)
            step(state.log, "equipment bonuses applied again", function() return equipmentBonuses(state, pawn) end)
            step(state.log, "shield after them", function() return shieldNow(pawn) end)
            step(state.log, "legendary ability", function() return legendaryBack(pawn, state.legendaryAtStart) end)
            noteAmmo(state, pawn)          -- a weapon changed on the airship: its gauge is noted as it arrives
            step(state.log, "weapon meters emptied", function() return emptyMeters(pawn) end)
            step(state.log, "full health", function() return refill(pawn, state.lanternStart) end)
            step(state.log, "potions back", function() return restoreSupplies(state, pc) end)
        end
        -- the player's side stops the old music first (main.lua), then the players are removed
        get(function() pc:ClientMessage("TrialRestartF6:oldmusic", FName("Event"), 0.0); return true end)
        state.musicAt = os.clock() + 1.5
        step(state.log, "modifier timers started again", restartModifierTimers)
        step(state.log, "mission time back to full", function()
            gm:SetMissionTimeRemaining(gm.TotalMissionTimeInSeconds)
            return gm.TotalMissionTimeInSeconds
        end)
        step(state.log, "interface back", function()
            gs:MulticastUpdateAirshipState(false, true, ARRIVED, state.hunt, 1)
            return "sent"
        end)
        state.fuelTextAt = os.clock() + FUEL_TEXT_DELAY
    elseif state.fuelTextAt and os.clock() >= state.fuelTextAt then
        state.fuelTextAt = nil
        step(state.log, "show the time left", function() gm:FirstTimeMissionWarning(); return "done" end)
    end
    if state.musicAt and os.clock() >= state.musicAt then
        state.musicAt = nil
        step(state.log, "music players", oneMusicPlayer)
    end
end

-- The arrival cinematic plays in full after a restart too. But the second time round the server never sees it
-- end, and the player would stay stuck: if it is still running well past its normal length, end it.
local CINEMATIC_LIMIT = 32       -- seconds; it lasts under 30
local SKIP_GIVE_UP = 6           -- after F4: should it still be there after this long, it is left to play
local function watchCinematic(state, pc)
    local function tell(word)
        get(function() pc:ClientMessage("TrialRestartF6:" .. word, FName("Event"), 0.0); return true end)
    end
    local cinematic = arrivalCinematic(state)
    if not cinematic then
        if state.cinematicSince then                                                     -- it ended by itself
            if state.skip then
                state.log(string.format("  arrival cinematic over in %.1f s", os.clock() - state.cinematicSince))
                tell("skipped")
            end
            state.watch, state.cinematicSince = false, nil
        end
        return
    end
    if not state.cinematicSince then
        state.cinematicSince, state.screenChecked, state.nextSkip = os.clock(), false, 0
    end
    -- F4: the player's side runs it through many times faster (main.lua). It is over at once, on both sides, and you
    -- are set down on the platform as at its normal end. (The game's own skip does nothing for this cinematic, and
    -- ending it from here leaves it playing on your screen.)
    if state.skip and os.clock() - state.cinematicSince < SKIP_GIVE_UP then
        if os.clock() >= state.nextSkip then
            state.nextSkip = os.clock() + 0.2
            tell("skip")
        end
        return
    end
    -- the cinematic closes the airship screen itself, as the first time. A second later, the player's side is asked
    -- to close it should it still be there (main.lua): it would hide the whole cinematic.
    if not state.screenChecked and os.clock() - state.cinematicSince >= 1.0 then
        state.screenChecked = true
        step(state.log, "airship screen gone?", function()
            pc:ClientMessage("TrialRestartF6:cinematic", FName("Event"), 0.0)
            return "asked"
        end)
    end
    if os.clock() - state.cinematicSince < CINEMATIC_LIMIT then return end
    -- the server side only: the player's game has finished its own by now, and telling it again makes it crash on exit
    step(state.log, "the arrival cinematic did not end: end it", function() cinematic:AllClientsCompleteServerOnly(); return "done" end)
    state.watch, state.cinematicSince = false, nil
end

-- The move back to the airship can apply a little late, and leaves the character with a size of 0 (invisible).
local function giveSizeBack(state, pawn)
    if not valid(pawn) or get(function() return pawn:GetActorScale3D().X end, 1) > 0.5 then return end
    step(state.log, "character size back", function() pawn:SetActorScale3D({ X = 1.0, Y = 1.0, Z = 1.0 }); return "done" end)
end

-- The new arrival cinematic, as it is set up on the player's side, switches the character's gameplay back on (at a
-- first departure it is set up before the airship, so nothing happens there). The server then has the character on the
-- island while you see it on the airship, and its corrections make it blink about once a second: they are held back
-- while you are on the airship. (Switching the gameplay off again instead could leave your screen no longer followed
-- after a long wait there.)
local function holdCorrections(state, pawn, hold)
    if not valid(pawn) then return end
    local movement = get(function() return pawn.CharacterMovement end)
    if not valid(movement) then return end
    if get(function() return movement.bIgnoreClientMovementErrorChecksAndCorrection end, hold) == hold then return end
    step(state.log, hold and "position corrections held back" or "position corrections back", function()
        movement.bIgnoreClientMovementErrorChecksAndCorrection = hold
        return "done"
    end)
end

-- Getting up after being downed leaves a fifth of the health, and that can reach the server seconds after a restart:
-- health is kept full until the trial starts (nothing can hurt you before that).
local function keepHealthy(state, gs, pawn)
    if not valid(pawn) then return end
    if (get(function() return gs.arena_gamestate_bpc.CurrentState end) or ARENA_STARTED) >= ARENA_STARTED then return end
    local health, most = get(function() return pawn:GetHealth() end), get(function() return pawn:GetMaxHealth() end)
    if not health or not most or health >= most - 0.5 then return end
    fullHealth(pawn)
    state.log(string.format("  health was %.0f before the start: full again (%.0f)", health, most))
end

-- At a first departure the character does not "look at" anything on the airship. After a restart it does, and the head
-- keeps aiming where the camera looked on the island (turned aside, hair jumping). Only the player's side can switch
-- that off (main.lua), and the game may switch it back on: asked for as long as we are on the airship.
local function lookAhead(state, pc)
    if os.clock() < (state.nextLookAhead or 0) then return end
    state.nextLookAhead = os.clock() + 0.5
    local ok, problem = pcall(function() pc:ClientMessage("TrialRestartF6:airship", FName("Event"), 0.0) end)
    if not ok and not state.lookFailed then
        state.lookFailed = true
        state.log("head not straightened: " .. tostring(problem))
    end
end

local function askResultsAway(state, pc)
    if os.clock() >= state.resultsUntil then state.resultsUntil = nil return end
    if os.clock() < state.nextResults then return end
    state.nextResults = os.clock() + 1.5
    get(function() pc:ClientMessage("TrialRestartF6:results", FName("Event"), 0.0); return true end)
end

-- The arena's own start zone only works once: after a restart, the trial (and its clock) is started here when
-- the player walks into that same zone.
local function startTrial(state, gs, pc)
    local current = get(function() return gs.arena_gamestate_bpc.CurrentState end)
    if current ~= ARENA_READY then
        if current and current > ARENA_READY then state.armStart = false end   -- already started
        return
    end
    if not valid(state.zone) then
        for _, t in ipairs(get(function() return FindAllOf("TriggerBox") end, {})) do
            if valid(t) and t:GetFName():ToString() == "StartTrial" then state.zone = t end
        end
    end
    if not valid(state.zone) or not get(function() return state.zone:IsOverlappingActor(pc.Pawn) end) then return end
    step(state.log, "start the trial", function()
        FindFirstOf("arena_mode_bpc_C"):AuthStartArena()
        for _, level in ipairs(get(function() return FindAllOf("arena_ramsgate_design_00_C") end, {})) do
            if valid(level) then level.L_HasStartedTrials = true end
        end
        return "arena " .. tostring(gs.arena_gamestate_bpc.CurrentState)
    end)
    state.armStart = false
end

local function reset(state, pc)
    local gm, gs = world(state)
    local log = state.log
    local function after(seconds, fn, ready)
        state.queue[#state.queue + 1] = { delay = seconds, fn = fn, ready = ready }
    end
    state.queue = {}

    log("F6: before  " .. snapshot(gm, gs, pc) .. " " .. details(gm, pc))
    if state.fast then worldSpeed(state, pc, 1.0) end
    state.catchUntil = nil
    local hunt = get(function() return gs.MatchmakerHuntID:ToString() end, "")
    state.watch, state.cinematicSince = true, nil
    state.hunt = hunt
    state.arriving, state.fuelTextAt = true, nil
    state.placeBoss = state.bossHunt == hunt
    state.restarted = true          -- from now on the airship is no longer "as before the first departure"
    state.restartedAt = os.clock()

    -- after a death or a kill: the results screen is taken down on the player's side (main.lua), with its way back to
    -- town. It can still be on its way there, so this is asked for a while (askResultsAway).
    if get(function() return gs.InProgressGameSubState end) == END_OF_HUNT then
        state.resultsUntil, state.nextResults = os.clock() + RESULTS_WATCH, 0
        log("  results screen to close on the player's side")
    end
    local dead = get(function() return pc.Pawn end)
    if valid(dead) then forgetDeath(state, gm, dead) end
    unfinishMatch(state, gs)
    state.killedSince, state.lostSince = nil, nil

    -- the defeat music and the like, on the player's side (main.lua)
    get(function() pc:ClientMessage("TrialRestartF6:silence", FName("Event"), 0.0); return true end)
    state.musicAt = nil
    step(log, "banners away", function() return removeBanners(gm) end)
    step(log, "pylons away", removePylons)
    step(log, "leftovers away", function() return removeLeftovers(gm, dead) end)
    for _, b in ipairs(behemoths(gm)) do
        step(log, "remove " .. b:GetFName():ToString(), function() b:K2_DestroyActor(); return "done" end)
    end
    step(log, "empty behemoth list", function() gm.SpawnedBehemoths:Empty(); return "done" end)
    step(log, "behemoth not spawned yet", function() gm.BehemothSpawned = false; return "done" end)
    step(log, "mission timer cleanup", function() gm:CleanupMissionTimer(); return "done" end)
    resetArena(state, gs)
    state.armStart = true
    for _, level in ipairs(get(function() return FindAllOf("arena_ramsgate_design_00_C") end, {})) do
        if valid(level) then step(log, "level: trial not started", function() level.L_HasStartedTrials = false; return "done" end) end
    end

    -- back to the airship: the game loads its levels again, on the server and for the player
    after(0.3, function()
        step(log, "BeginPreMatchAirship", function() gm:BeginPreMatchAirship(); return "done" end)
        if get(function() return gs.InProgressGameSubState end) ~= AIRSHIP then
            step(log, "substate to airship", function() return gs:SetInProgressGameSubState(AIRSHIP) end)
        end
        step(log, "played arrival cinematic away", removeArrivalCinematic)
    end)

    -- the same character goes back on the airship, once its level is there (6 s at most). A new one would
    -- come without working lantern and omnicell buttons on the player's side.
    after(0.7, function()
        local ps = pc.PlayerState
        step(log, "not ready", function() ps.bReadyToStartGame = false; ps.ReadyForMission = false; ps:SetInAirship(true); return "done" end)
        local start = airshipStart()
        local pawn = pc.Pawn
        if not valid(pawn) or not start then log("  no character or no airship start found") return end
        holdCorrections(state, pawn, true)
        step(log, "character back on the airship, gameplay off", function()
            pawn:SetGameplayActiveForPlayer(false, true, start:GetTransform())
            return "done"
        end)
        -- that move leaves the character with a size of 0 (invisible): give it its size back, and put the weapon
        -- away. The player's side does the same for itself (main.lua).
        step(log, "full size", function() pawn:SetActorScale3D({ X = 1.0, Y = 1.0, Z = 1.0 }); return "done" end)
        step(log, "weapon away", function() pawn:TrySheatheWeapon(false); return pawn:GetCurrentWeaponSheatheState() end)
        step(log, "tonic buffs gone", function() return clearTimedBuffs(pawn) end)
        step(log, "shields gone", function() return removeShields(pawn) .. ", left " .. shieldNow(pawn) end)
        step(log, "weapon meters emptied", function() return emptyMeters(pawn) end)
        step(log, "full health", function() return refill(pawn, state.lanternStart) end)
        step(log, "potions back", function() return restoreSupplies(state, pc) end)
    end, function() return airshipStart() ~= nil end)

    -- the preparation screen (countdown, Equipment, Ready) opens on this update
    after(1.0, function()
        step(log, "airship screen", function()
            gs:MulticastUpdateAirshipState(true, false, gm.TotalPreMatchAirshipDurationSeconds, hunt, 1)
            return "sent for " .. hunt
        end)
        -- only now that everyone is back on the airship: spawned any earlier, it starts playing by itself (camera
        -- in the sky, a second behemoth)
        step(log, "new arrival cinematic", function() return newArrivalCinematic(gm) end)
    end)

    -- The airship camera is the player's side's business (main.lua), as at the first departure: setting it here
    -- made the view jump behind the character when pressing Ready.
    after(1.0, function()
        resetArena(state, gs)
        -- announced a second time: the move above can reach the player's side late, after the first one
        if not get(function() return pc.PlayerState.bReadyToStartGame end, true) then
            step(log, "airship screen again", function()
                gs:MulticastUpdateAirshipState(true, false, gm.TotalPreMatchAirshipDurationSeconds - 2, hunt, 1)
                return "sent"
            end)
        end
        log("F6: after   " .. snapshot(gm, gs, pc) .. " " .. details(gm, pc))
    end)
end

-- A solo trial still has two "players": the game records a replay through a controller of its own
-- (ArchonReplayController on a DemoNetConnection). Only real network players count.
local function connectedPlayers()
    local count = 0
    for _, c in ipairs(get(function() return FindAllOf("PlayerController") end, {})) do
        local connection = get(function() return c.Player end)
        if valid(c) and valid(connection) and not connection:GetFName():ToString():find("Demo") then count = count + 1 end
    end
    return count
end

-- runs the next queued step when its delay is over (and what it waits for is there)
local function runQueue(state)
    local next = state.queue and state.queue[1]
    if not next then return end
    local now = os.clock()
    if not next.at then next.at = now + next.delay end
    if now < next.at then return end
    if next.ready and now < next.at + 6 and not get(next.ready, false) then return end
    table.remove(state.queue, 1)
    next.fn()
end

function M.tick(state, context, source, asked)
    local gm, gs = world(state, context)
    if not gm then
        if asked then state.log("F6 ignored: not a trial arena") end
        return
    end

    -- the hook's object is the controller (camera) or the character (move)
    local pc = context
    if source == "move" then pc = context.Controller end
    if not valid(pc) then return end

    if asked then
        local sub = get(function() return gs.InProgressGameSubState end)
        local players = connectedPlayers()
        if not callsWork() then state.log("F6 ignored: this UE4SS cannot call game functions (Mods tab: turn Trials and Gauntlet Reset off and on again with the game closed)")
        elseif players > 1 then state.log("F6 ignored: " .. players .. " connected players (solo only)")
        elseif sub ~= ON_HUNT and sub ~= END_OF_HUNT then state.log("F6 ignored: not on the hunt (substate " .. tostring(sub) .. ")")
        elseif state.queue and state.queue[1] then state.log("F6 ignored: a restart is already running")
        elseif arrivalCinematic(state) then
            state.wanted, state.skip = true, state.skipAsked
            -- F4 during a cinematic: that one is skipped too
            if state.skip then state.watch, state.cinematicSince = true, nil end
            state.log("F6 noted: the restart comes when the arrival cinematic is over")
        else
            state.lateEnd, state.skip = false, state.skipAsked
            reset(state, pc)
        end
    end

    if not (state.queue and state.queue[1]) then
        local sub = get(function() return gs.InProgressGameSubState end)
        if state.wanted and not arrivalCinematic(state) then
            state.wanted, state.lateEnd = false, false
            if sub == ON_HUNT or sub == END_OF_HUNT then reset(state, pc) end
        -- an ending of the attempt given up can still arrive after the restart (nothing new has started): back again, once
        elseif sub == END_OF_HUNT and state.armStart and not state.lateEnd
            and state.restartedAt and os.clock() - state.restartedAt < 30 then
            state.lateEnd = true
            state.log("the ending of the previous attempt came late")
            reset(state, pc)
        end
    end

    if state.resultsUntil then askResultsAway(state, pc) end

    -- F6 pressed during the death animation: the character only goes down a little later, and that is undone then
    if state.armStart and state.restartedAt and os.clock() - state.restartedAt < DEATH_WATCH then
        local pawn = get(function() return pc.Pawn end)
        if valid(pawn) and get(function() return pawn["Bleed Out State"] or pawn.BleedoutState ~= 0 end) then
            forgetDeath(state, gm, pawn)
            step(state.log, "full health", function() return refill(pawn, state.lanternStart) end)
        end
    end

    runQueue(state)

    -- a kill moves the hunt to its end by itself, so this is watched in both
    local hunt = get(function() return gs.InProgressGameSubState end)
    if not (state.queue and state.queue[1]) and (hunt == ON_HUNT or hunt == END_OF_HUNT) then stopClock(state, gm, gs, hunt) end

    if not (state.queue and state.queue[1]) and get(function() return gs.InProgressGameSubState end) == ON_HUNT then
        -- on its own: should a position not be readable, the arrival and the start of the trial still happen
        local placed, problem = pcall(keepBehemothPlace, state, gm, gs)
        if not placed and not state.placeFailed then
            state.placeFailed = true
            state.log("behemoth place not kept: " .. tostring(problem))
        end
        arrival(state, gm, gs, pc)
        -- after a restart, the player's side keeps an eye on its quick bar (healing flask, not revive syringe)
        if state.restarted and os.clock() >= (state.nextHud or 0) then
            state.nextHud = os.clock() + 1
            get(function() pc:ClientMessage("TrialRestartF6:hud", FName("Event"), 0.0); return true end)
        end
        if state.watch then watchCinematic(state, pc) end
        if state.armStart then startTrial(state, gs, pc) end
        finishIfStuck(state, gm, gs)
    elseif not (state.queue and state.queue[1]) and get(function() return gs.InProgressGameSubState end) == AIRSHIP then
        local pawn = get(function() return pc.Pawn end)
        if state.restarted then holdCorrections(state, pawn, true) end
        giveSizeBack(state, pawn)
        if state.restarted then lookAhead(state, pc) end
    end

    -- off the airship, your position is checked as usual again
    if state.restarted and not (state.queue and state.queue[1])
        and get(function() return gs.InProgressGameSubState end) ~= AIRSHIP then
        holdCorrections(state, get(function() return pc.Pawn end), false)
    end

    -- only until you have landed: after that, what you spend is yours to spend
    if state.restarted and state.arriving and state.armStart and not (state.queue and state.queue[1]) then
        keepHealthy(state, gs, get(function() return pc.Pawn end))
    end

    if not state.restarted and not state.bossAge
        and get(function() return gs.arena_gamestate_bpc.CurrentState end) == ARENA_READY then
        state.bossAge = behemothAge(gm)
        if state.bossAge then state.log(string.format("  behemoth %.1f s old at the first landing", state.bossAge)) end
    end

    if not state.restarted and not state.lanternStart
        and get(function() return gs.arena_gamestate_bpc.CurrentState end) == ARENA_READY then
        state.lanternStart = lanternCharge(get(function() return pc.Pawn end))
        if state.lanternStart then
            state.legendaryAtStart = legendaryReady(pc.Pawn)
            state.lanternStart.omnicell = omnicellCharge(pc.Pawn)
            noteAmmo(state, pc.Pawn)
            state.log(string.format("  lantern at the first landing: %.2f %.2f", state.lanternStart[1], state.lanternStart[2]))
            state.log("  omnicell gauge at the first landing: " .. tostring(state.lanternStart.omnicell))
        end
    end

    -- journal: one line each time something changes
    if os.clock() >= (state.nextSnapshot or 0) then
        state.nextSnapshot = os.clock() + 1
        if not (state.queue and state.queue[1]) then
            local sub = get(function() return gs.InProgressGameSubState end)
            if sub == ON_HUNT then noteSupplies(state, pc) end
            state.rescues = state.rescues or get(function() return gm["Player Rescues Remaining"] end)
            if sub == AIRSHIP and not state.restarted then
                local found = effects(get(function() return pc.Pawn end))
                if next(found) then state.airshipEffects = found end
            end
        end
        local now = snapshot(gm, gs, pc)
        if now ~= state.last then
            state.last = now
            state.log(now .. " " .. details(gm, pc))
        end
    end
end

return M
