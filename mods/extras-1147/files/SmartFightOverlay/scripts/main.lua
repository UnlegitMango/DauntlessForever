-- SmartFightOverlay: damage meter, fight timer, part health and Behemoth health for Dauntless 1.14.7 (UE4SS).
print("[SmartFightOverlay] v3.3 loaded\n")

-- the mod's folder is the one that holds scripts\main.lua, whatever it is called and wherever the game is
-- (relative to the game's Win64 folder if the script's own path cannot be read)
local Dir = "ue4ss/Mods/SmartFightOverlay"
do
    local Info = debug and debug.getinfo and debug.getinfo(1, "S")
    local Src = Info and Info.source or ""
    if Src:sub(1, 1) == "@" then
        local ModDir = Src:sub(2):gsub("\\", "/"):match("^(.*)/[Ss]cripts/[^/]+$")
        if ModDir and ModDir ~= "" then Dir = ModDir end
    end
end

-- ===== settings =====================================================
-- If the automatic name looks wrong, type your name between the quotes:
local NameOverride = ""

-- When the timer starts, per game mode:
--  "control" = the airship cutscene is over (the game leaves cinematic mode)
--  "landing" = the game's "restart player" signal (in escalations that comes during loading!)
--  "arrival" = as soon as the map's game state exists (loading screen)
-- If the chosen signal never comes, your first hit starts the timer.
local StartWhen = { hunting = "control", escalation = "control", gauntlet = "control", hunt = "control" }   -- control = the airship scene is over

-- hunting grounds: the timer runs from the airship scene's end until you leave, but the
-- damage meter is per Behemoth. A fight starts when the game says a Behemoth is in combat
-- (or, if no such signal is seen, at the first hit on it) and ends at its death; the next
-- Behemoth starts the meter from zero.
local PerBehemoth = { hunting = true, hunt = true }

-- Modes whose time ends at the LAST Behemoth kill: when you leave, the time and the
-- damage are set back to that kill.
local EndAtLastKill = { escalation = true, gauntlet = true }

-- Escalations always have this many Behemoths: the clock stops right at that kill.
local EscalationKills = 7

-- Modes that show every Slayer of the party from the start (0 until they hit) until you
-- leave. In the other modes (hunting grounds) a Slayer appears with their first hit.
-- Part breaks are counted from the gauntlet's own "player broke a part" signal (server copy),
-- shared with your game's copy through breaks.txt.
local KeepEveryone = { trial = true, gauntlet = true, escalation = true }

-- Gauntlets: the number of rounds comes from the game (RoundStructures), so the clock
-- stops at the last Behemoth's kill. Then it shows the game's own countdown at that
-- moment: the time left, with every kill's +2:00 (the last one too) and every part
-- break's +0:30. If the countdown can't be read, the plain time to the last kill stays.

-- Unknown maps: first hit starts, Behemoth death stops, and a hit more than
-- NewFightGap seconds after a death starts a new fight.
local NewFightGap = 2

-- ===================================================================

-- Names (optional): places.txt in this mod's folder, one map per line, e.g.
--  adventure_tundra_jamima = The Blazeworks
-- F3 in the game resets the meter and re-reads the file.

local InstanceId = (tostring({}):match("(%x+)$") or "0") .. "-" .. tostring(os.time())
print("[SmartFightOverlay] mod folder: " .. Dir .. "\n")
-- the working files live in the data folder (dfparts.dll and the overlay create it)
local Data = Dir .. "/data"
local MyPath = Data .. "/meter-" .. InstanceId .. ".json"   -- every copy writes its own file
local PlacesPath = Dir .. "/places.txt"
local GauntletTimePath = Data .. "/gauntlet-time.txt"   -- server copy -> your game's copy
local MePath = Data .. "/me.txt"                    -- your Slayer's name, from your game to the server copies
local GauntletInfoPath = Data .. "/gauntlet-info.txt"   -- level / rounds, same way

-- Inside the damage hook the game waits for us, so log lines made there are only
-- queued and printed by the file updater a moment later (the console can be slow).
local InHook = false
local LogQueue = {}
local function Log(Text)
    local Line = string.format("[SmartFightOverlay] [%s] [%s] %s\n", os.date("%H:%M:%S"), InstanceId, Text)
    if InHook then table.insert(LogQueue, Line); return end
    print(Line)
end
local function FlushLog()
    if #LogQueue == 0 then return end
    local Lines = LogQueue
    LogQueue = {}
    for _, Line in ipairs(Lines) do print(Line) end
end
Log("Loaded, writing to " .. MyPath)
-- the meter files of game copies that are closed are deleted (copies.txt lists them all;
-- a file whose "wall" time is over a minute old belongs to a copy that is gone)
local CopiesPath = Data .. "/copies.txt"
local function CleanCopies()
    local Keep, Names = {}, {}
    local F = io.open(CopiesPath, "r")
    if F then for L in F:lines() do if L ~= "" then table.insert(Names, L) end end; F:close() end
    local Removed = 0
    for _, N in ipairs(Names) do
        if N ~= MyPath and not Keep[N] then
            local G = io.open(N, "r")
            if G then
                local T = G:read("*a") or ""; G:close()
                local W = tonumber(T:match('"wall":(%d+)'))
                if W and os.time() - W > 60 then os.remove(N); Removed = Removed + 1
                else Keep[N] = true end
            end
        end
    end
    Keep[MyPath] = true
    local Out = {}
    for N in pairs(Keep) do table.insert(Out, N) end
    F = io.open(CopiesPath, "w")
    if F then F:write(table.concat(Out, "\n") .. "\n"); F:close() end
    if Removed > 0 then Log(string.format("Deleted %d meter file(s) of closed game copies", Removed)) end
end
CleanCopiesLater = CleanCopies
pcall(CleanCopies)

-- ---------------------------------------------------------------- places.txt
local Places = {}                         -- key -> name
local function LoadPlaces()
    Places = {}
    local F = io.open(PlacesPath, "r")
    if not F then return end
    for Line in F:lines() do
        if not Line:match("^%s*#") then
            local Key, Name = Line:match("^%s*([^=%s]+)%s*=%s*(.-)%s*$")
            if Key then
                Name = Name:gsub("%s*|.*$", "")          -- old "| airship" flags are ignored now
                Places[Key:lower()] = Name
            end
        end
    end
    F:close()
end
LoadPlaces()


-- "/Game/Maps/islands/x/adventure_tundra_jamima.adventure_tundra_jamima" -> "adventure_tundra_jamima"
local function MapKey(Map)
    local Last = (Map or ""):match("([^/]+)$") or ""
    return (Last:gsub("%..*$", "")):lower()
end

local function Title(S)
    return (S:gsub("_", " "):gsub("(%a)(%w*)", function(A, B) return A:upper() .. B end))
end

-- what kind of map is this? The game state's class says it:
-- BPGS_ArchonExploration (hunting grounds), _Escalation, _Gauntlet, _Arena (trials), _Archon (Ramsgate)
local function KindOf(GsClass, Map)
    local C = string.lower(GsClass or "")
    if C:find("escalation", 1, true) then return "escalation" end
    if C:find("gauntlet", 1, true) then return "gauntlet" end
    if C:find("arena", 1, true) then return "trial" end
    if C:find("exploration", 1, true) then return "hunting" end
    local M = string.lower(Map or "")
    if M:find("/arenas/", 1, true) then return "trial" end
    if M:find("/maps/ramsgate/", 1, true) then return "hub" end
    if M:find("/escalation/", 1, true) then return "escalation" end
    if M:find("/maps/islands/", 1, true) then return "hunting" end
    return "hunt"
end

local GauntletLevel = nil    -- gauntlet_gamestate_bpc.LevelNumber
local GauntletRounds = nil   -- Behemoths to kill: all Content entries of all RoundStructures
local GauntletRoundCount = nil
local GauntletVitality = false   -- a Vitality modifier is on (the overlay shows Part and Part Breaks)
local GauntletLimit = nil    -- GauntletModeSpecification.TimeLimit (420 on level 1)

local function PlaceName(Map, Kind)
    local Key = MapKey(Map)
    if Places[Key] and Places[Key] ~= "" then return Places[Key] end
    if Kind == "trial" then return "Trial" end
    if Kind == "hub" then return "Ramsgate" end
    if Kind == "gauntlet" then return GauntletLevel and ("Gauntlet lvl " .. GauntletLevel) or "Gauntlet" end
    if Kind == "escalation" then
        local Element = Key:match("escalation_island_(%a+)")
        return Element and (Title(Element) .. " Escalation") or "Escalation"
    end
    -- "adventure_tundra_jamima" -> "Tundra Jamima"
    return Title((Key:gsub("^adventure_", ""):gsub("_persistent$", ""):gsub("_%d+$", "")))
end

-- ---------------------------------------------------------------- state
local Stats
local FightNo = 0
local Role = "?"          -- client (your game) or server (a local server process)
local Kind = "hunt"       -- hunting / escalation / gauntlet / trial / hub / hunt
local Place = ""
local CurrentMap = nil
local CachedGameState = nil
local PlayerName = "Slayer"
local NameBySource = {}      -- character full name -> Slayer name
local MyName = nil
local MyNameFromFile = false
local MyNameTries = 0
local ArrivedAt = 0          -- os.clock() when the current map arrived
local ArrivedWall = 0        -- os.time() of the same moment
local CinematicSeen = false  -- the airship cutscene started on this map
local CinematicOn = false    -- ...and is still playing
-- you have control on this map (the airship / intro scene is over). The overlay shows nothing before.
local Controlled = false
local LandedAt = nil         -- your Slayer was (re)started here: with no scene within 3 s that counts as control
local LevelTries = 0         -- gauntlet: attempts to read the level on this map
local Visit = 0              -- counts map arrivals: the same island twice is two visits
local function HereKey() return tostring(CurrentMap) .. "#" .. Visit end

local function Reset()
    FightNo = FightNo + 1
    Stats = {
        Hits = 0, Crits = 0, Core = 0, Part = 0, Stagger = 0, MaxHit = 0,
        FirstHit = nil, EndTime = nil, Mode = Kind, Place = Place, Session = false,
        Bonus = 0,            -- trial: seconds taken off by part breaks
        FinalTime = nil,      -- trial / gauntlet: the game's own completion time
        Fought = {},          -- hunting grounds: Behemoth actor path -> { t = last hit, dead }
        BehFight = 0,         -- hunting grounds: Behemoth fights on this map
        FightStart = nil, FightEnd = nil,
        Players = {},         -- Slayer name -> { Name, Hits, Crits, Core, Part, Stagger, MaxHit }
    }
end
Reset()

local function Num(Value)
    if type(Value) == "number" then return Value end
    return 0
end

local function Json(S)
    S = tostring(S or "")
    S = S:gsub('[%c"\\]', function(Ch)
        if Ch == '"' then return '\\"' elseif Ch == "\\" then return "\\\\" end
        return " "
    end)
    return '"' .. S .. '"'
end

local function Elapsed()
    if Stats.FinalTime then return Stats.FinalTime end
    if not Stats.FirstHit then return 0 end
    local T = (Stats.EndTime or os.clock()) - Stats.FirstHit - Stats.Bonus
    if T < 0 then T = 0 end
    return T
end

-- hunting grounds: the current Behemoth fight
function FightElapsed()
    if not Stats.FightStart then return 0 end
    return math.max(0, (Stats.FightEnd or os.clock()) - Stats.FightStart)
end
function FightRunning() return Stats.FightStart ~= nil and Stats.FightEnd == nil end

local function PlayersJson()
    local List, Total = {}, 0
    for _, P in pairs(Stats.Players or {}) do table.insert(List, P); Total = Total + P.Core end
    table.sort(List, function(A, B)
        local Am, Bm = (A.Name == MyName), (B.Name == MyName)
        if Am ~= Bm then return Am end
        if A.Core ~= B.Core then return A.Core > B.Core end
        return (A.Order or 0) < (B.Order or 0)
    end)
    local Me = MyName and Stats.Players[MyName] or nil
    if not MyName and #List == 1 then Me = List[1] end
    local Parts = {}
    for I, P in ipairs(List) do
        if I > 8 then break end
        table.insert(Parts, string.format(
            '{"name":%s,"me":%s,"hits":%d,"crits":%d,"core":%.0f,"part":%.0f,"stagger":%.0f,"wound":%.0f,"max":%.0f,"share":%.2f,"idle":%.1f,"breaks":%d}',
            Json(P.Name), tostring(P == Me), P.Hits, P.Crits, P.Core, P.Part, P.Stagger, P.Wound or 0, P.MaxHit,
            Total > 0 and (100 * P.Core / Total) or 0,
            -- seconds since this Slayer's last hit (after the end: counted up to the end)
            math.max(0, (Stats.FightEnd or Stats.EndTime or os.clock()) - (P.LastHit or 0)), P.Breaks or 0))
    end
    return "[" .. table.concat(Parts, ",") .. "]", Me, Total, #List
end

local function WriteJson()
    -- "elapsed" is measured right before the write; the overlay adds the file's age.
    -- top-level numbers are yours; "players" has every Slayer (you first), "share" = % of all core damage
    local PlayersText, Me, Total, Count = PlayersJson()
    local Mine = Me or Stats
    if MyName and not Me and Count > 0 then
        Mine = { Hits = 0, Crits = 0, Core = 0, Part = 0, Stagger = 0, MaxHit = 0 }   -- others hit, you did not yet
    end
    if NameOverride ~= "" then PlayerName = NameOverride
    elseif Me then PlayerName = Me.Name
    elseif MyName then PlayerName = MyName end
    local Text = string.format(
        '{"inst":%s,"role":%s,"fight":%d,"t0":%.3f,"mode":%s,"place":%s,"name":%s,"hits":%d,"crits":%d,"started":%s,"ended":%s,"elapsed":%.3f,"core":%.0f,"part":%.0f,"stagger":%.0f,"max":%.0f,"exact":%s,"runtime":%.3f}',
        Json(InstanceId), Json(Role), FightNo, Stats.FirstHit or -1, Json(Stats.Mode), Json(Stats.Place), Json(PlayerName),
        Mine.Hits, Mine.Crits, tostring(Stats.FirstHit ~= nil), tostring(Stats.EndTime ~= nil or Stats.FinalTime ~= nil),
        Elapsed(), Mine.Core, Mine.Part, Mine.Stagger, Mine.MaxHit, tostring(Stats.FinalTime ~= nil),
        Stats.FirstHit and math.max(0, (Stats.EndTime or os.clock()) - Stats.FirstHit - Stats.Bonus) or 0)
    Text = Text:sub(1, -2) .. string.format(',"wall":%d,"total":%.0f,"vitality":%s,"players":%s,"kills":%s,"parts":%s,"boss":%s,"here":%s,"control":%s}', os.time(), Total,
        tostring(Stats.Mode == "gauntlet" and GauntletVitality), PlayersText,
        Stats.Mode == "gauntlet" and KillsJson() or "[]", PartsModes[Stats.Mode] and PartsJson() or "[]",
        (PartsModes[Stats.Mode] and BossFileFresh and BossJsonText) or "null",
        Json(CurrentMap and Kind or "away"), tostring(Controlled or Stats.FirstHit ~= nil))
    if PerBehemoth[Stats.Mode] and Stats.Session then
        Text = Text:sub(1, -2) .. string.format(',"perbeh":true,"bf":%d,"fstarted":%s,"fended":%s,"fel":%.3f}',
            Stats.BehFight or 0, tostring(Stats.FightStart ~= nil), tostring(Stats.FightEnd ~= nil), FightElapsed())
    end
    local File = io.open(MyPath, "w")
    if File then
        File:write(Text)
        File:close()
    end
end

-- ---------------------------------------------------------------- helpers (game thread only)
local function FullNameOf(Obj)
    local Name = nil
    pcall(function()
        if Obj and Obj:IsValid() then Name = Obj:GetFullName() end
    end)
    return Name
end

-- "Class /Game/Maps/x/y.y:PersistentLevel.Thing" -> "/Game/Maps/x/y.y", "Class"
local function MapOf(FullName)
    if not FullName then return nil end
    return string.match(FullName, "^%S+%s+([^:]+):"), string.match(FullName, "^(%S+)")
end

local function LiveObjects(ClassName, Map)
    local Out = {}
    pcall(function()
        local All = FindAllOf(ClassName)
        if not All then return end
        for _, Obj in ipairs(All) do
            local Name = FullNameOf(Obj)
            if Name and not string.find(Name, "Default__", 1, true)
                and (not Map or string.find(Name, Map, 1, true)) then
                table.insert(Out, Obj)
            end
        end
    end)
    return Out
end

-- only the game you play has a LocalPlayer (the local server copies have none)
MyLocalPlayer = nil
local function DetectRole()
    local L = LiveObjects("LocalPlayer")
    MyLocalPlayer = L[1]
    if #L > 0 then return "client" end
    return "server"
end

-- the combat text component sits on the actor that was hit
local function TargetOf(Context)
    local Name = nil
    pcall(function() Name = Context:get():GetFullName() end)
    if not Name then return "unknown" end
    local Actor = string.match(Name, ":PersistentLevel%.([^%.]+)") or Name
    return (string.gsub(Actor, "_%d+$", ""))
end

-- ---------------------------------------------------------------- every Slayer separately
-- Each hit's SourceActor is a Slayer; its PlayerState has the name. You are the Slayer of
-- your game's LocalPlayer; the server copies get your name from me.txt.

local function SourceName(Pawn, Source)
    local N = NameBySource[Source]
    if N then return N end
    pcall(function()
        local Ps = Pawn.PlayerState
        if Ps and Ps:IsValid() then N = Ps.PlayerNamePrivate:ToString() end
    end)
    if N and N ~= "" then
        NameBySource[Source] = N
        Log("Slayer seen: " .. N)
        return N
    end
    return (string.match(Source, "([^%.]+)$") or "Slayer")    -- no name yet: asked again next hit
end

-- game thread (hits): your own name, from your game's LocalPlayer
local function FindMyName()
    if (MyName and not MyNameFromFile) or MyNameTries >= 30 or Role == "server" then return end
    MyNameTries = MyNameTries + 1
    for _, Lp in ipairs({ MyLocalPlayer }) do
        local N = nil
        pcall(function() N = Lp.PlayerController.PlayerState.PlayerNamePrivate:ToString() end)
        if N and N ~= "" then
            MyName, MyNameFromFile = N, false
            Log("You are: " .. N)
            local F = io.open(MePath, "w")
            if F then F:write(N .. "\n"); F:close() end
            return
        end
    end
end

-- file updater (no game objects): server copies learn your name from your game
local function PickUpMyName()
    if MyName then return end
    local F = io.open(MePath, "r")
    if not F then return end
    local N = F:read("*l")
    F:close()
    if N and N ~= "" then
        MyName, MyNameFromFile = N, true
        Log("You are: " .. N .. " (from your game)")
    end
end

local function CopyPlayers(P)
    local Out = {}
    for K, V in pairs(P or {}) do
        Out[K] = { Name = V.Name, Hits = V.Hits, Crits = V.Crits, Core = V.Core, Part = V.Part,
                   Stagger = V.Stagger, MaxHit = V.MaxHit, Order = V.Order, LastHit = V.LastHit, Breaks = V.Breaks,
                   Wound = V.Wound }
    end
    return Out
end

-- game thread (tick / hits): every Slayer of the party, from the game state's PlayerArray.
-- In trials, gauntlets and escalations they are added with 0 so the overlay shows them all.
local RosterAt, RosterLogged = 0, {}
local function AddToRoster(T, N)
    T.Players = T.Players or {}
    if T.Players[N] then return end
    local Count = 0
    for _ in pairs(T.Players) do Count = Count + 1 end
    T.Players[N] = { Name = N, Hits = 0, Crits = 0, Core = 0, Part = 0, Stagger = 0, MaxHit = 0, Order = Count + 1, Breaks = 0 }
end
function ReadRoster()
    local Now = os.clock()
    if Now - RosterAt < 1 then return end
    RosterAt = Now
    if not (KeepEveryone[Kind] and Stats.Mode == Kind and CurrentMap) then return end
    local Gs = CachedGameState
    local Ok = false
    pcall(function() Ok = Gs ~= nil and Gs:IsValid() end)
    if not Ok then return end
    local Names = {}
    pcall(function()
        Gs.PlayerArray:ForEach(function(_, Elem)
            pcall(function()
                local Ps = Elem:get()
                if Ps and Ps:IsValid() then
                    local N = Ps.PlayerNamePrivate:ToString()
                    if N and N ~= "" then table.insert(Names, N) end
                end
            end)
        end)
    end)
    for _, N in ipairs(Names) do
        AddToRoster(Stats, N)
        if Stats.LastKill then AddToRoster(Stats.LastKill, N) end
        if not RosterLogged[N] then
            RosterLogged[N] = true
            Log("In the party: " .. N)
        end
    end
end

-- ---------------------------------------------------------------- Behemoth names
-- The game's own name (GetBehemothFullName) when it is a plain name, else the codename
-- turned into the Behemoth's name ("moonface_alpha_bp_C" -> "Shrike"). Unknown codenames are
-- named in behemoths.txt in this mod's folder (optional, one per line: code = Name).
local BehemothBase = {
    beaver = "Gnasher", mcbeaver = "Gnasher", mcrollin = "Pangar", moonface = "Shrike", rock = "Skarn",
    sally = "Charrogg", salt = "Valomyr", scissors = "Kharabak", paper = "Koshai", snowflake = "Skraev",
    lerawr = "Embermane", lavaroller = "Hellion", fulgar = "Drask", shockmane = "Stormclaw",
    bullseye = "Quillshot", electroquill = "Nayzaga", host = "Boreus", bugbear = "Rezakiri",
    crowbear = "Shrowd", shadowcat = "Riftstalker", randall = "Thrax", crystal = "Chronovore",
    thunderbird = "Malkarion", armstrong = "Torgadoro", funguy = "Agarus", mint = "Urska",
    terramane = "Fenroar", habanero = "Phaelanx", mantis = "Sahvyt", amber = "Alyra", krolachi = "Krolachi",
}
local BehemothElement = { frost = "Frost", ice = "Frost", blaze = "Blaze", fire = "Blaze", shock = "Shock",
    terra = "Terra", umbral = "Umbral", radiant = "Radiant" }
local BehemothsPath = Dir .. "/behemoths.txt"
local BehemothFile = nil
local function LoadBehemothFile()
    BehemothFile = {}
    local F = io.open(BehemothsPath, "r")
    if not F then return end
    for Line in F:lines() do
        local K, V = Line:match("^%s*([%w_]+)%s*=%s*(.-)%s*$")
        if K then BehemothFile[K:lower()] = V end
    end
    F:close()
end
function NiceBehemoth(Code)
    if not BehemothFile then LoadBehemothFile() end
    local C = tostring(Code or ""):lower():gsub("_bp_c$", ""):gsub("_c$", ""):gsub("_bp$", "")
    if BehemothFile[C] and BehemothFile[C] ~= "" then return BehemothFile[C] end
    local Base, Element, Heroic = nil, nil, false
    for Tok in C:gmatch("[^_]+") do
        if BehemothBase[Tok] and not Base then Base = BehemothBase[Tok]
        elseif BehemothElement[Tok] then Element = BehemothElement[Tok]
        elseif Tok == "heroic" then Heroic = true end
    end
    if not Base then
        local Words = {}
        for Tok in C:gmatch("[^_]+") do
            if not (Tok == "aq" or Tok == "sq" or Tok == "normal" or Tok == "new" or Tok == "alpha" or Tok == "beta"
                    or Tok == "heroic" or BehemothElement[Tok] or Tok:match("^%d+$")) then table.insert(Words, Title(Tok)) end
        end
        Base = #Words > 0 and table.concat(Words, " ") or C
    end
    return (Heroic and "Heroic " or "") .. (Element and (Element .. " ") or "") .. Base
end
-- from the object's name only (calling game functions on a dying Behemoth can crash the game)
function BehemothNameOf(Path)
    local Class = (tostring(Path):match("([^%.:]+)$") or tostring(Path)):gsub("_%d+$", "")
    return NiceBehemoth(Class)
end

-- hit Behemoths of this run (names only): which one died, when OnDeath does not say
HitBehemoths = {}
function NoteBehemoth(Path)
    local L = Path:lower()
    if L:find("minion", 1, true) or L:find("playercharacter", 1, true) then return end
    local B = HitBehemoths[Path]
    if not B then
        B = { path = Path }
        HitBehemoths[Path] = B
    end
    B.t = os.clock()
end

-- a Behemoth's actor path ("/Game/...:PersistentLevel.Name_C_5"), from an actor path or a full name
function BehemothPath(Name)
    if not Name then return nil end
    local P = (tostring(Name):gsub("^%S+%s+", "")):match("^(.-:PersistentLevel%.[^%.]+)")
    if not P then return nil end
    local L = P:lower()
    if L:find("minion", 1, true) or L:find("playercharacter", 1, true) then return nil end
    -- only Behemoths (barrels and other things you can hit are not): "lerawr_heroic_bp_C_..."
    local Name = (L:match("persistentlevel%.(.+)$") or L)
    if not (Name:find("_bp_c", 1, true) or Name:find("behemoth", 1, true)) then return nil end
    -- Koshai's vines, shields etc. are named like Behemoths: once the game's Behemoths are known, only they count
    if not NoFilter and BehemothMaps and BehemothMaps[P:match("^(.-):") or ""] and not Behemoths[P] and not DeadBehemoths[P] then return nil end
    return P
end

-- hunting grounds: a new Behemoth fight. The meter starts from zero; the hunt timer goes on.
function Engage(Bp, How)
    if not (PerBehemoth[Stats.Mode] and Stats.Session and not Stats.EndTime) then return false end
    local Now = os.clock()
    if FightRunning() then
        if Bp and not Stats.Fought[Bp] then
            Stats.Fought[Bp] = { t = Now }
            if next(Stats.Fought, next(Stats.Fought)) then Log("Another Behemoth joined the fight: " .. BehemothNameOf(Bp)) end
        end
        return false
    end
    Stats.Hits, Stats.Crits, Stats.Core, Stats.Part, Stats.Stagger, Stats.MaxHit = 0, 0, 0, 0, 0, 0
    Stats.Players = {}
    Stats.Fought = {}
    Stats.LastKill = nil
    Stats.EndedUnnamed = nil
    Stats.BehFight = (Stats.BehFight or 0) + 1
    Stats.FightStart = Now
    Stats.FightEnd = nil
    if Bp then Stats.Fought[Bp] = { t = Now } end
    Log(string.format("Behemoth fight %d on %s started (%s), %.1fs into the hunt: meter from zero",
        Stats.BehFight, tostring(Stats.Place), How, Now - (Stats.FirstHit or Now)))
    if not InHook then pcall(WriteJson) end
    return true
end

function EndFight(Label)
    if not FightRunning() then return false end
    Stats.FightEnd = os.clock()
    Log(string.format("Behemoth fight %d ended by %s after %.2fs (hunt timer goes on)", Stats.BehFight, Label, FightElapsed()))
    return true
end

-- the game says no Behemoth is in combat any more: a fight nobody hit in is dropped
function Disengage(How)
    if FightRunning() and Stats.Hits == 0 then
        Log(string.format("Behemoth fight %d dropped: out of combat before any hit (%s)", Stats.BehFight, How))
        Stats.FightStart = nil
        Stats.BehFight = Stats.BehFight - 1
    end
end

-- gauntlet: every kill with the countdown after its +2:00
function RecordKill(DyingPath)
    Stats.KillList = Stats.KillList or {}
    local Path = DyingPath
    if not (Path and HitBehemoths[Path] and not HitBehemoths[Path].listed) then
        local Best = nil
        for _, B in pairs(HitBehemoths) do
            if not B.listed and (not Best or B.t > Best.t) then Best = B end
        end
        if not Best then for _, B in pairs(HitBehemoths) do if not Best or B.t > Best.t then Best = B end end end
        if Best then Path = Best.path end
    end
    if Path and HitBehemoths[Path] then HitBehemoths[Path].listed = true end
    local K = { name = Path and BehemothNameOf(Path) or "Behemoth", t = os.clock() }
    local B = LastLevelTimer
    if B and B.reason == 1 and os.clock() - B.at <= 1.5 and not B.used then
        B.used = true
        K.after, K.added = B.left, B.delta
    end
    table.insert(Stats.KillList, K)
    Log(string.format("Kill %d listed: %s, countdown after the kill %s", #Stats.KillList, K.name,
        K.after and string.format("%.3fs", K.after) or "(not yet)"))
    if Path then pcall(PartsDead, Path) end
end
-- the kill's +2:00 message from the game, usually right after the death signal
function KillBroadcast(B)
    local L = Stats.KillList
    local K = L and L[#L]
    if K and not K.after and os.clock() - K.t <= 3 then
        B.used = true
        K.after, K.added = B.left, B.delta
        Log(string.format("Kill %d: countdown after the kill %.3fs", #L, K.after))
    end
end
function KillsJson()
    local Parts = {}
    for I, K in ipairs(Stats.KillList or {}) do
        if I > 12 then break end
        local After = K.after and string.format("%.3f", GameMs(K.after)) or "null"
        local At = K.after and string.format("%.3f", K.after - (K.added or 120)) or "null"
        table.insert(Parts, string.format('{"name":%s,"left":%s,"after":%s}', Json(K.name), At, After))
    end
    return "[" .. table.concat(Parts, ",") .. "]"
end

-- ---------------------------------------------------------------- part health
-- dfparts.dll (loaded below, in your game's copy) writes the nearest Behemoth's parts to data\bossparts.txt.
local BreakLogs = 0           -- "Part broken" lines in UE4SS.log (at most 40 per map)
local DeadKeys = {}          -- Behemoths that died: never shown again
local PartsJsonText = "[]"
local function KeyOfBehemoth(Path) return tostring(Path):match("([^%.:]+)$") or tostring(Path) end
function PartsNewMap() DeadKeys = {}; PartsJsonText = "[]"; BreakLogs = 0 end
-- a Behemoth died: its parts are not shown again (the last reading stays 2 s, see PickUpBossParts)
function PartsDead(BehPath) DeadKeys[KeyOfBehemoth(BehPath)] = true end

-- dfparts.dll (in this folder, built from the loader's source: see Loader1147-PartsFile-source.zip) is loaded
-- here, in your game's copy only. It writes data\bossparts.txt; its log is data\dfparts.log.
local PartsDllTried = false
local PartsDllNote = nil
function LoadPartsDll()
    if Role ~= "client" then return end
    if PartsDllTried then
        if PartsDllNote then Log(PartsDllNote .. " (said at start)") end   -- again on every arrival: UE4SS.log is
        return                                                              -- cleared when a server copy starts
    end
    PartsDllTried = true
    local Path = (Dir .. "/dfparts.dll"):gsub("/", "\\")
    local F = io.open(Path, "rb")
    if not F then
        PartsDllNote = "No dfparts.dll at " .. Path .. ": no part health"
    else
        F:close()
        if not (package and package.loadlib) then
            PartsDllNote = "This UE4SS cannot load dfparts.dll (no package.loadlib)"
        else
            local Ok, Res, Err = pcall(package.loadlib, Path, "*")
            if Ok and Res then PartsDllNote = "dfparts.dll loaded from " .. Path .. " (its log: dfparts.log)"
            else PartsDllNote = "dfparts.dll did not load: " .. tostring(Ok and Err or Res) end
        end
    end
    Log(PartsDllNote)
end

local BossPartsPath = Data .. "/bossparts.txt"
BossFileFresh = false
local BossNow = nil          -- { key, order = {}, [name] = { cur, max, broken } }
local BossHeld = nil         -- the previous Behemoth's list, kept 2 s after it is gone (dead)
local BossFileLogged = false
local BossNoteAt = 0
BossJsonText = "null"
PartBreakEvents = {}
local BreakLines = 0
local BossVisit = -1
-- part list and health bar also in hunting grounds and escalations
PartsModes = { gauntlet = true, trial = true, hunting = true, escalation = true, hunt = true }
OpenWorld = { hunting = true, escalation = true, hunt = true }
-- leaving the map (loading screen): the part list and health bar are cleared right away
-- (the dead Behemoths stay in DeadKeys until the next map, so they cannot come back meanwhile)
function PartsLeaving() BossNow, BossHeld = nil, nil; PartsJsonText = "[]"; BossJsonText = "null" end
-- a Trial starts again on the same map (Trial Restart). The game says so a moment before the old Behemoth is gone, so
-- that one is passed over until it has disappeared or the new one is there: its part list must not stay for the next try.
local LastObj, OldObj = nil, nil
function PartsRestart() PartsLeaving(); PartBreakEvents = {}; OldObj = LastObj end
-- the fight begins: a list still held is from the try before
function PartsFightStart() BossHeld = nil end
-- one break of a part (a part that hit 0 and refilled, or was cut off, counts once)
function MarkBreak(P, Now, Why)
    if P.broken and P.lastBreakAt and Now - P.lastBreakAt < 4 then return end
    P.broken = true
    P.lastBreakAt = Now
    P.breaks = (P.breaks or 0) + 1
    if BreakLogs < 40 then BreakLogs = BreakLogs + 1; Log(string.format("Part broken: %s (%s, break %d)", tostring(P.name), Why or "?", P.breaks)) end
end
function PickUpBossParts()
    if Role ~= "client" then return end
    local F = io.open(BossPartsPath, "r")
    if not F then
        BossFileFresh = false
        if BossNoteAt == 0 and Kind == "gauntlet" then
            BossNoteAt = 1; Log("No bossparts.txt: dfparts.dll is not writing it (see dfparts.log)")
        end
        return
    end
    local Ts = tonumber(F:read("*l") or "")
    local J = F:read("*l") or ""
    F:close()
    if not Ts or J:sub(1, 1) ~= "{" or J:sub(-1) ~= "}" then return end    -- being written: keep the last
    if os.time() - Ts > 3 then
        BossFileFresh = false
        if BossNoteAt < 2 and Kind == "gauntlet" then
            BossNoteAt = 2; Log(string.format("bossparts.txt is old (%d s): dfparts.dll stopped writing it", os.time() - Ts))
        end
        return
    end
    BossFileFresh = true
    if not BossFileLogged then BossFileLogged = true; Log("Part health from the loader (bossparts.txt)") end
    local Now = os.clock()
    if BossVisit ~= Visit then BossVisit, BossNow, BossHeld = Visit, nil, nil end
    local Obj = J:match('"obj":"(.-)"')
    LastObj = Obj
    if OldObj and Obj ~= OldObj then OldObj = nil end
    local Live = Obj and Obj ~= "" and Obj ~= OldObj and not DeadKeys[Obj]
    if BossNow and (not Live or BossNow.key ~= Obj) then
        BossHeld = BossNow; BossHeld.gone = Now; BossNow = nil          -- dead (or another one is nearer)
        BossHeld.dead = not Live or DeadKeys[BossHeld.key] == true
    end
    if Live then
        if not BossNow then BossNow = { key = Obj, order = {} } end
        local BC, BM = J:match('"beh":".-","cur":([%-%d%.]+),"max":([%-%d%.]+)')
        BossNow.cur, BossNow.max = tonumber(BC), tonumber(BM)            -- the Behemoth's own health bar
        -- at 0 it is dead: the game can report the body at full health again for a moment
        if BossNow.cur and BossNow.cur <= 0 and BossNow.max and BossNow.max > 0 then DeadKeys[Obj] = true end
        local Seen = {}
        local BehMax = tonumber(J:match('"beh":".-","cur":[%-%d%.]+,"max":([%-%d%.]+)')) or 0
        for Name, Cur, Max in J:gmatch('{"name":"(.-)","cur":([%-%d%.]+),"max":([%-%d%.]+)}') do
            Cur, Max = tonumber(Cur) or 0, tonumber(Max) or 0
            -- the Body "part" is not breakable: its health is far above the Behemoth's own (465m against 583k)
            if not (BehMax > 0 and Max > 10 * BehMax) and Name ~= "Body" then
                local P = BossNow[Name]
                if not P then P = { name = Name }; BossNow[Name] = P; table.insert(BossNow.order, Name) end
                -- a broken part refills to full right away: a jump up is a break when the game says one happened
                if P.cur and Max > 0 and Cur > P.cur + 0.05 * Max and not P.cut then
                    P.jumpAt = Now
                    -- a part refills to full the moment it breaks, from any health (a one-shot too). Hunting grounds
                    -- and escalations send no break message, so there (and in every mode, in case the message is
                    -- missed) any jump back up to full between two readings is a break. Up to 8 s between them: the
                    -- game can stall for a few seconds the first time a part breaks (break effects, loot)
                    if Cur >= 0.99 * Max and P.seenAt and Now - P.seenAt <= 8 then
                        P.jumpUsed = Now
                        MarkBreak(P, Now, string.format("%.0f%% to full", 100 * P.cur / Max))
                    end
                end
                P.seenAt = Now
                -- some parts (heads of Embermane, Stormclaw, Fenroar ...) can be broken again: a broken part
                -- that refilled and takes damage again shows its health again (with how often it broke)
                if P.broken and not P.cut and Max > 0 and Cur > 0 and P.cur and Cur < P.cur
                    and Cur < 0.98 * Max and Now - (P.lastBreakAt or 0) > 1 then
                    P.broken = false
                    if BreakLogs < 40 then BreakLogs = BreakLogs + 1; Log("Part takes damage again after its break: " .. Name) end
                end
                P.cur, P.max = math.max(0, Cur), Max
                if Cur <= 0 and Max > 0 and not P.broken then MarkBreak(P, Now, "at 0") end
                Seen[Name] = true
            end
        end
        for _, Name in ipairs(BossNow.order) do
            if not Seen[Name] then                                             -- the part actor is gone: cut off
                local P = BossNow[Name]
                if not P.cut then
                    P.cut = true
                    if not P.broken then MarkBreak(P, Now, "cut off") end
                end
            end
        end
    end
    -- each part break the game announced (countdown +30) goes to the part that refilled within 3 s of it
    -- (the one nearest in time, if more than one did)
    local Keep = {}
    for _, At in ipairs(PartBreakEvents) do
        local Best = nil
        if BossNow then
            for _, Name in ipairs(BossNow.order) do
                local P = BossNow[Name]
                if not P.cut and P.jumpAt and P.jumpAt ~= P.jumpUsed and math.abs(P.jumpAt - At) <= 3 and (not Best or math.abs(P.jumpAt - At) < math.abs(Best.jumpAt - At)) then Best = P end
            end
        end
        if Best then
            Best.jumpUsed = Best.jumpAt
            MarkBreak(Best, Now, "game's break message")
            if BreakLines < 6 then BreakLines = BreakLines + 1; Log("Part break matched to a part (it refilled to full)") end
        elseif Now - At < 5 then table.insert(Keep, At) end
    end
    PartBreakEvents = Keep
    -- in a trial the dead Behemoth's part list stays until you leave (a new map clears it);
    -- elsewhere it is kept 2 s. Its health bar always goes after 2 s.
    if BossHeld and Now - BossHeld.gone > 4 and Kind ~= "trial" then BossHeld = nil end
    -- every game mode (gauntlets with or without Vitality too)
    if not (Kind == "gauntlet" or Kind == "trial" or OpenWorld[Kind]) then PartsJsonText = "[]"; BossJsonText = "null"; return end
    -- hunting grounds: the part list and health bar show once the game says you fight a Behemoth
    if PerBehemoth[Kind] and Stats.Session and not (FightRunning() or (Stats.FightEnd and Now - Stats.FightEnd <= 4)) then
        PartsJsonText = "[]"; BossJsonText = "null"; return
    end
    -- a Behemoth that just died stays on screen 4 s (at 0), unless the next one is already being fought
    local HeldDead = BossHeld and BossHeld.dead and Now - BossHeld.gone <= 4
    local NowHurt = BossNow and BossNow.cur and BossNow.max and BossNow.cur < BossNow.max
    local ShowNow = BossNow and (not HeldDead or NowHurt) and BossNow or nil
    local B = ShowNow or (BossHeld and Now - BossHeld.gone <= 4 and BossHeld) or nil
    if B and B.max and B.max > 0 then
        BossJsonText = string.format('{"name":%s,"cur":%.0f,"max":%.0f}', Json(BehemothNameOf(B.key)),
            B == ShowNow and math.max(0, B.cur or 0) or 0, B.max)         -- held = dead: empty bar for its last 4 s
    else BossJsonText = "null" end
    local Out = {}
    for _, L in pairs({ [1] = BossHeld or false, [2] = ShowNow or false }) do
        if L then
            local BehName = BehemothNameOf(L.key)
            for _, Name in ipairs(L.order) do
                local P = L[Name]
                if #Out < 24 then                                         -- two lists of 12, dfparts.dll's limit
                    table.insert(Out, string.format('{"beh":%s,"name":%s,"cur":%.0f,"max":%.0f,"broken":%s,"breaks":%d}',
                        Json(BehName), Json(Name), P.broken and 0 or (P.cur or 0), P.max or 0, tostring(P.broken == true), P.breaks or 0))
                end
            end
        end
    end
    PartsJsonText = "[" .. table.concat(Out, ",") .. "]"
end
function PartsJson() return PartsJsonText end

-- ---------------------------------------------------------------- start / stop
local function StopClock(Label)
    if Stats.FirstHit and not Stats.EndTime then
        Stats.EndTime = os.clock()
        if Stats.FightStart and not Stats.FightEnd then Stats.FightEnd = Stats.EndTime end
        local K = Stats.LastKill
        if Stats.Session and EndAtLastKill[Stats.Mode] and K and K.t >= Stats.FirstHit then
            local Left = Elapsed()
            Stats.EndTime = K.t
            Stats.Hits, Stats.Crits, Stats.Core, Stats.Part, Stats.Stagger, Stats.MaxHit =
                K.Hits, K.Crits, K.Core, K.Part, K.Stagger, K.MaxHit
            Stats.Players = CopyPlayers(K.Players)
            if Left - Elapsed() > 0.1 then
                Log(string.format("%s: time set back to the last kill (%.2fs; stop signal came at %.2fs)", Stats.Place, Elapsed(), Left))
            end
        end
        Log(string.format("Fight #%d (%s) stopped by %s after %.2fs", FightNo, Stats.Place, Label, Elapsed()))
        pcall(WriteJson)
        return true
    end
    return false
end

local function StartSession(How)
    Reset()
    Stats.Session = true
    Stats.SessionMap = HereKey()
    Stats.FirstHit = os.clock()
    Stats.StartWall = os.time()
    HitBehemoths = {}
    Log(string.format("Fight #%d: %s (%s) timer started on %s", FightNo, Place, Kind, How))
    if not InHook then pcall(WriteJson) end    -- in the damage hook the updater writes it
end

-- a new map: called when its game state is created (airship) or, as a fallback, on landing
local function OnArrive(Map, GsClass, GsObj, How)
    StopClock("map change")
    CurrentMap = Map
    CachedGameState = GsObj
    ArrivedAt = os.clock()
    ArrivedWall = os.time()
    CinematicSeen = false
    CinematicOn = false
    Controlled = false
    LandedAt = nil
    LevelTries = 0
    Visit = Visit + 1
    RosterLogged = {}
    pcall(PartsNewMap)
    Role = DetectRole()
    pcall(LoadPartsDll)
    Kind = KindOf(GsClass, Map)
    GauntletLevel = nil
    GauntletRounds = nil
    GauntletRoundCount = nil
    GauntletVitality = false
    GauntletLimit = nil
    Place = PlaceName(Map, Kind)
    local Msg = string.format("Arrived (%s): %s | key=%s kind=%s place=%s role=%s gamestate=%s",
        How, Map, MapKey(Map), Kind, Place, Role, tostring(GsClass))
    Log(Msg)

    if Kind ~= "trial" and Kind ~= "hub" then
        Reset()    -- every hunt map starts empty (the last result is not carried into the next airship)
        pcall(WriteJson)
    end
    if Kind == "trial" then
        Reset()
        Log(string.format("Fight #%d: trial, timer starts with the countdown", FightNo))
        pcall(WriteJson)
    elseif StartWhen[Kind] == "arrival" then
        StartSession("arrival (" .. How .. ")")
    end
    -- the others wait for their signal. "here" in the file tells the overlay where you are, so it hides
    -- the meter in Ramsgate and while you leave a map
end

local function SessionRunningHere()
    return Stats.Session and Stats.SessionMap == HereKey()
end

-- the gauntlet's own component on the game state
local function GauntletComp()
    local Comp = nil
    pcall(function()
        local Gs = CachedGameState
        if not (Gs and Gs:IsValid()) then return end
        pcall(function()
            local C = Gs.gauntlet_gamestate_bpc
            if C and C:IsValid() then Comp = C end
        end)
        if Comp then return end
        Gs.BlueprintCreatedComponents:ForEach(function(_, Elem)
            local C = Elem:get()
            if not Comp and C and C:IsValid() and string.find(C:GetFullName(), ".gauntlet_gamestate_bpc", 1, true) then
                Comp = C
            end
        end)
    end)
    return Comp
end

local function Pretty(Row)   -- "HM_HOST_BOMBER" -> "Host Bomber"
    local S = tostring(Row):gsub("^HM_", ""):gsub("_", " "):lower()
    return (S:gsub("(%a)([%w]*)", function(A, B) return A:upper() .. B end))
end
local function ReadModifiers(Comp)
    local Parts = {}
    pcall(function()
        local List = Comp.GauntletTuningSpecification.Modifier
        for I = 1, List:GetArrayNum() do
            local Row = List[I].RowName:ToString()
            if Row ~= "None" then table.insert(Parts, Pretty(Row) .. " (all rounds)") end
            if Row:upper():find("VITAL", 1, true) then GauntletVitality = true end
        end
    end)
    pcall(function()
        local Rounds = Comp.GauntletModeSpecification.RoundStructures
        for R = 1, Rounds:GetArrayNum() do
            local Content = Rounds[R].Content
            for C = 1, Content:GetArrayNum() do
                local E = Content[C]
                local Row = E.Modifier.RowName:ToString()
                if Row:upper():find("VITAL", 1, true) then GauntletVitality = true end
                if Row ~= "None" then
                    table.insert(Parts, string.format("%s (round %d, %s)", Pretty(Row), R, E.BehemothName:ToString()))
                end
            end
        end
    end)
    return Parts
end

-- game thread only (hooks): level, rounds, time limit and modifiers. Your game's copy
-- may get these from the server a bit later ("0 rounds" right after the airship),
-- so missing pieces are read again later.
-- the level, rounds and modifiers once the gauntlet's countdown has started (game thread, once a second)
local LevelEarlyAt = 0
-- The modifiers may reach your game's copy after the rounds, and the numbers from the other copy may be those of the
-- gauntlet before. So the game is looked at again every second (at most 10 minutes) until a Vitality modifier is seen.
local RecheckAt, RecheckVisit, RecheckTries = 0, -1, 0
local function WriteGauntletInfo()   -- for the other copies
    local F = io.open(GauntletInfoPath, "w")
    if not F then return end
    F:write(string.format("%d %d %d %s %s\n", os.time(), GauntletLevel, GauntletRounds, tostring(GauntletLimit),
        GauntletVitality and "vitality" or "-"))
    F:close()
end
function RecheckGauntlet()
    if RecheckVisit ~= Visit then RecheckVisit = Visit; RecheckTries = 0 end
    local Now = os.clock()
    if GauntletVitality and RecheckTries > 0 or RecheckTries >= 600 or math.abs(Now - RecheckAt) < 1 then return end
    RecheckAt = Now
    local Comp = GauntletComp()
    if not Comp then return end
    local N = nil
    pcall(function() N = tonumber(Comp.LevelNumber) end)
    if not N or N <= 0 then return end
    RecheckTries = RecheckTries + 1
    if math.floor(N) ~= GauntletLevel then
        Log(string.format("Gauntlet level %s was from the gauntlet before: this is level %d", tostring(GauntletLevel), N))
        GauntletLevel, GauntletRounds, GauntletRoundCount, GauntletLimit, GauntletVitality = nil, nil, nil, nil, false
        LevelTries = 0
        ReadGauntletLevel()
        return
    end
    if GauntletVitality then return end
    local Mods = ReadModifiers(Comp)
    if GauntletVitality then
        Log("Gauntlet modifiers (arrived late): " .. table.concat(Mods, ", "))
        WriteGauntletInfo()
    end
end
function ReadLevelEarly()
    if Kind ~= "gauntlet" then return end
    if GauntletLevel and GauntletRounds then pcall(RecheckGauntlet) return end
    if LevelTries >= 60 then return end
    if TimerSeenVisit ~= Visit and not Stats.Session then return end
    local Now = os.clock()
    if Now - LevelEarlyAt < 1 then return end
    LevelEarlyAt = Now
    pcall(ReadGauntletLevel)
end
function ReadGauntletLevel()
    if Kind ~= "gauntlet" or (GauntletLevel and GauntletRounds) then return end
    LevelTries = LevelTries + 1
    local Comp = GauntletComp()
    if not Comp then return end
    if not GauntletLevel then
        local N = nil
        pcall(function() N = tonumber(Comp.LevelNumber) end)
        if not N or N <= 0 then return end
        GauntletLevel = math.floor(N)
        Place = PlaceName(CurrentMap, Kind)
        if Stats.SessionMap == HereKey() or not Stats.Session then Stats.Place = Place end
    end
    pcall(function()
        local Spec = Comp.GauntletModeSpecification
        local Rounds = Spec.RoundStructures
        local NR = Rounds:GetArrayNum()
        local L = tonumber(Spec.TimeLimit)
        if NR and NR > 0 then
            -- a round can hold 2 Behemoths: count every Content entry (one per Behemoth)
            local Total = 0
            for I = 1, NR do
                local InRound = 0
                pcall(function()
                    local Content = Rounds[I].Content
                    for C = 1, Content:GetArrayNum() do
                        local Name = nil
                        pcall(function() Name = Content[C].BehemothName:ToString() end)
                        if Name ~= "None" and Name ~= "" then InRound = InRound + 1 end
                    end
                end)
                Total = Total + math.max(InRound, 1)
            end
            GauntletRoundCount = NR
            GauntletRounds = Total
        end
        if L and L > 0 then GauntletLimit = L end
    end)
    pcall(function()
        local Over = tonumber(Comp.GauntletTuningSpecification.TimeLimitOverride)
        if Over and Over > 0 then GauntletLimit = Over end
    end)
    if not GauntletRounds then
        if LevelTries == 1 then Log(string.format("Gauntlet level %d, rounds not known yet", GauntletLevel)) end
        return
    end
    Log(string.format("Gauntlet level %d: %s rounds, %d Behemoths, time limit %s s", GauntletLevel,
        tostring(GauntletRoundCount), GauntletRounds, tostring(GauntletLimit)))
    do
        local Mods = ReadModifiers(Comp)
        local Text = #Mods > 0 and table.concat(Mods, ", ") or "none"
        Log("Gauntlet modifiers: " .. Text)
        WriteGauntletInfo()
    end
end

-- file updater (no game objects): rounds from the copy that could read them
local function PickUpGauntletInfo()
    if Kind ~= "gauntlet" or (GauntletRounds and GauntletVitality) then return end
    local F = io.open(GauntletInfoPath, "r")
    if not F then return end
    local Line = F:read("*l") or ""
    F:close()
    local Ts, Lvl, Rounds, Limit, Vit = Line:match("^(%d+) (%d+) (%d+) (%S+)%s*(%S*)")
    Ts, Lvl, Rounds = tonumber(Ts), tonumber(Lvl), tonumber(Rounds)
    if not (Ts and Lvl and Rounds) or Rounds <= 0 or Ts < ArrivedWall - 120 then return end
    if GauntletLevel and GauntletLevel ~= Lvl then return end
    if GauntletRounds then   -- only the modifiers were missing
        if Vit == "vitality" then GauntletVitality = true; Log("Gauntlet with Vitality (from the other copy)") end
        return
    end
    GauntletRounds = Rounds
    GauntletLimit = tonumber(Limit) or GauntletLimit
    GauntletVitality = (Vit == "vitality")
    if not GauntletLevel then
        GauntletLevel = Lvl
        Place = PlaceName(CurrentMap, Kind)
        if Stats.SessionMap == HereKey() or not Stats.Session then Stats.Place = Place end
    end
    Log(string.format("Gauntlet level %d: %d Behemoths%s (from the other copy)", Lvl, Rounds, GauntletVitality and ", Vitality" or ""))
end

local function OnControl(Label)
    if not Controlled then
        Controlled = true
        Log(string.format("Control on %s (%s, %.1fs after arrival)", tostring(Place), Label, os.clock() - (ArrivedAt or os.clock())))
    end
    pcall(ReadGauntletLevel)
    if StartWhen[Kind] == "control" and not SessionRunningHere() then
        StartSession("control (" .. Label .. string.format(", %.1fs after arrival)", os.clock() - ArrivedAt))
    end
end

local function OnLeaving(Label)
    if not CurrentMap then return end
    Log("Leaving " .. MapKey(CurrentMap) .. " (" .. Label .. ")")
    StopClock("leaving the map (" .. Label .. ")")
    CurrentMap = nil
    CachedGameState = nil
    pcall(PartsLeaving)
    pcall(WriteJson)                         -- the overlay hears about it right away
end

-- you got control of your Slayer
local function OnLanded(Pc)
    local Map = MapOf(FullNameOf(Pc))
    if not Map then return end
    if Map ~= CurrentMap then
        local Gs = LiveObjects("GameStateBase", Map)[1]
        local _, GsClass = MapOf(FullNameOf(Gs))
        OnArrive(Map, GsClass, Gs, "landing")
    end
    if not LandedAt then LandedAt = os.clock() end
    if StartWhen[Kind] == "landing" and not SessionRunningHere() then
        StartSession("landing")
    elseif Stats.Session and Stats.SessionMap == HereKey() and not Stats.EndTime then
        Log(string.format("Got control on %s, %.1fs after the timer started", Place, Elapsed()))
    end
end

-- ---------------------------------------------------------------- hits
LastHitAny = nil
local function HandleEntry(Entry, Now, Target, ActorPath)
    local Source = ""
    local Pawn = nil
    pcall(function() Pawn = Entry.SourceActor; Source = Pawn:GetFullName() end)
    -- projectiles and effects: the Slayer is their Instigator or Owner (as the 1.6.2 DamageMeter does it)
    if Pawn and not string.find(Source, "BP_PlayerCharacter_C", 1, true) then
        for _, Field in ipairs({ "Instigator", "Owner" }) do
            local O, N = nil, nil
            pcall(function() O = Pawn[Field]; N = O:GetFullName() end)
            if N and string.find(N, "BP_PlayerCharacter_C", 1, true) then
                Pawn, Source = O, N
                break
            end
        end
    end
    if not string.find(Source, "BP_PlayerCharacter_C", 1, true) then return end     -- not a Slayer's hit

    local C, P, S = 0, 0, 0
    pcall(function() C = Num(Entry.CoreDamage) end)
    pcall(function() P = Num(Entry.PartDamage) end)
    pcall(function() S = Num(Entry.StaggerDamage) end)
    -- wound damage: the game calls it expose damage
    local W = 0
    pcall(function()
        local V = Entry.ExposeDamage
        if type(V) ~= "number" then V = Entry.WoundDamage end
        if type(V) == "number" then W = V end
    end)
    local Crit = false
    pcall(function() if Entry.bIsCrit == true then Crit = true end end)


    -- backup start: the timer's signal never came, so the first hit starts it
    if StartWhen[Kind] and CurrentMap and not SessionRunningHere() then
        StartSession("first hit (its start signal did not come)")
    end

    if Stats.Session or Stats.Mode == "trial" then
        -- after the end only the last moment counts (the killing blow arrives a bit late)
        if Stats.EndTime and (Now - Stats.EndTime) > NewFightGap then return end
        if PerBehemoth[Stats.Mode] and Stats.Session and not Stats.EndTime then
            local Bp = BehemothPath(ActorPath)
            local F = Bp and Stats.Fought[Bp]
            if not FightRunning() then
                local Grace = Stats.FightEnd and (Now - Stats.FightEnd) <= NewFightGap
                if F and not F.dead and Stats.EndedUnnamed and Now - Stats.FightEnd > 1.5 then
                    -- an unnamed death signal (someone else's kill?) ended it, but this one still takes hits
                    Stats.FightEnd = nil
                    Stats.EndedUnnamed = nil
                    Log(string.format("%s still alive: Behemoth fight %d goes on", BehemothNameOf(Bp), Stats.BehFight))
                elseif F and (F.dead or Stats.EndedUnnamed) then
                    if not Grace then return end          -- hits on the dead one: only the killing blow
                elseif Bp then
                    Engage(Bp, "first hit on " .. BehemothNameOf(Bp))
                elseif not Grace then
                    return                                -- not a Behemoth, and no fight running
                end
            elseif Bp then
                Engage(Bp, "hit")                         -- adds a second Behemoth to the running fight
            end
            if Bp and Stats.Fought[Bp] and FightRunning() then Stats.Fought[Bp].t = Now end
        end
    elseif Stats.EndTime then
        local Since = Now - Stats.EndTime
        if Since > NewFightGap then
            Reset()
            Log(string.format("New fight #%d: hit %.2fs after the last stop, target %s", FightNo, Since, Target))
        end
    end

    pcall(FindMyName)
    pcall(ReadRoster)
    local Who = SourceName(Pawn, Source)
    LastHitAny = { who = Who, t = Now }
    local Targets = { Stats }
    -- the killing blow's numbers arrive just after the death signal: they belong to that kill
    if Stats.LastKill and (Now - Stats.LastKill.t) <= NewFightGap then table.insert(Targets, Stats.LastKill) end
    for _, T in ipairs(Targets) do
        T.Hits = T.Hits + 1
        T.Core = T.Core + C
        T.Part = T.Part + P
        T.Stagger = T.Stagger + S
        if math.max(C, P) > T.MaxHit then T.MaxHit = math.max(C, P) end   -- Max: the biggest core or part number
        if Crit then T.Crits = T.Crits + 1 end
        T.Players = T.Players or {}
        local Pl = T.Players[Who]
        if not Pl then
            local N = 0
            for _ in pairs(T.Players) do N = N + 1 end
            Pl = { Name = Who, Hits = 0, Crits = 0, Core = 0, Part = 0, Stagger = 0, MaxHit = 0, Order = N + 1, Breaks = 0 }
            T.Players[Who] = Pl
        end
        Pl.Hits = Pl.Hits + 1
        Pl.Core = Pl.Core + C
        Pl.Part = Pl.Part + P
        Pl.Stagger = Pl.Stagger + S
        Pl.Wound = (Pl.Wound or 0) + (W or 0)
        if math.max(C, P) > Pl.MaxHit then Pl.MaxHit = math.max(C, P) end
        Pl.LastHit = Now
        if Crit then Pl.Crits = Pl.Crits + 1 end
    end
    if not Stats.FirstHit then
        Stats.FirstHit = Now   -- trial before the countdown was seen, or an unknown map
        if Role == "?" then Role = DetectRole() end
        Log(string.format("Fight #%d (%s, %s) started: first hit core=%.0f on %s", FightNo, Stats.Mode, Role, C, Target))
    end
end

local Ok, Err = pcall(function()
    RegisterHook(
        "/Script/Archon.ArchonCombatTextComponent:MulticastSendMultitypeCombatText",
        function(Context, EntriesParam)
            local Now = os.clock()
            if Kind == "gauntlet" then
                if not (GauntletLevel and GauntletRounds) and LevelTries < 200 then pcall(ReadGauntletLevel) end
                pcall(CheckGauntletOver)
            end
            InHook = true
            local PcallOk, PcallErr = pcall(function()
                local Target = TargetOf(Context)
                local ActorPath = nil
                pcall(function()
                    ActorPath = (Context:get():GetFullName():gsub("^%S+%s+", "")):match("^(.-:PersistentLevel%.[^%.]+)")
                end)
                if ActorPath and not ActorPath:find("PlayerCharacter", 1, true) then pcall(NoteBehemoth, ActorPath) end
                local Entries = EntriesParam:get()
                for Index = 1, #Entries do
                    local Entry = Entries[Index]
                    pcall(function() Entry = Entry:get() end)
                    HandleEntry(Entry, Now, Target, ActorPath)
                end
            end)
            InHook = false
            if not PcallOk then Log("Hook error: " .. tostring(PcallErr)) end
        end
    )
end)
if Ok then Log("Damage hook registered OK")
else Log("Damage hook registration FAILED: " .. tostring(Err)) end

-- ---------------------------------------------------------------- Behemoth death
NamedDeathVisit = nil      -- hunting grounds: the visit on which a named OnDeath signal came
-- the game's own gauntlet time at the last kill: time limit minus countdown left
-- show the countdown's time left as the final time, and hand it to the other copies
-- whole milliseconds, cut off the way the game does it (its times are 32-bit floats), so that the final time here
-- is the one on the game's own screens
function GameMs(V)
    local Good, Ms = pcall(function() return math.floor((string.unpack("<f", string.pack("<f", V * 1000)))) end)
    return Good and (Ms / 1000) or V
end
local function SetGauntletFinal(V, How)
    V = GameMs(V)
    Stats.FinalTime = V
    Log(string.format("Gauntlet final: %.3fs left on the countdown (%s)", V, How))
    pcall(WriteJson)
    local F = io.open(GauntletTimePath, "w")
    if F then
        F:write(string.format("%d %s %.3f\n", os.time(), tostring(GauntletLevel), V))
        F:close()
    end
end

LastLevelTimer = nil   -- last BroadcastLevelTimerToClients: { left, reason, delta, at }
function GauntletFinish(Left)
    if Left then
        SetGauntletFinal(Left, "read at the kill")
    else
        local B = LastLevelTimer
        if B and B.reason == 1 and os.clock() - B.at <= 1.5 then
            Stats.CountdownFromGame = true
            SetGauntletFinal(B.left, "game countdown, sent with the last kill")
        else
            Log(string.format("Gauntlet done in %.2fs, waiting for the game's countdown", Elapsed()))
        end
    end
end

-- file updater (no game objects): take the game time that the server copy wrote
local function PickUpGauntletTime()
    if Stats.Mode ~= "gauntlet" or not Stats.Session or not Stats.EndTime then return end
    if os.clock() - Stats.EndTime > 60 then return end
    local F = io.open(GauntletTimePath, "r")
    if not F then return end
    local Line = F:read("*l") or ""
    F:close()
    if Line == Stats.PickedLine then return end
    local Ts, Lvl, Exact = Line:match("^(%d+) (%S+) ([%d%.]+)")
    Ts, Exact = tonumber(Ts), tonumber(Exact)
    if not (Ts and Exact) or Ts < (Stats.StartWall or 0) then return end
    if GauntletLevel and Lvl ~= tostring(GauntletLevel) then return end
    Stats.PickedLine = Line
    Stats.FinalTime = Exact
    Log(string.format("Gauntlet countdown left from the server copy: %.3fs", Exact))
end

-- game thread only (hooks). The game flags the gauntlet's end when the last Behemoth
-- dies, maybe a moment after the death signal: so it is also checked on the following
-- death signals and hits, up to 15 s after a kill. The clock goes back to that kill.
function CheckGauntletOver()
    if Stats.Mode ~= "gauntlet" or not Stats.Session or Stats.EndTime then return end
    if not Stats.LastKill or os.clock() - Stats.LastKill.t > 15 then return end
    local Comp = GauntletComp()
    if not Comp then return end
    local E = nil
    pcall(function() E = Comp.bShouldEndGame end)
    if E ~= true then return end
    local Late = os.clock() - Stats.LastKill.t
    Log(string.format("The game says the gauntlet is over (seen %.2fs after kill %d)", Late, Stats.Kills))
    StopClock("gauntlet over (kill " .. Stats.Kills .. ")")
end

-- Which death signals are new kills. The 4 signals of one death come together, so a
-- signal within 5 s of a kill is the same death... unless ArchonBehemoth:OnDeath names a
-- different Behemoth: then it is a second kill (2 Behemoths in one gauntlet round).
local RecentKills = {}    -- { t = clock, who = actor name or nil }
local function IsNewKill(Who)
    local Now = os.clock()
    local Recent = {}
    for _, K in ipairs(RecentKills) do if Now - K.t <= 5 then table.insert(Recent, K) end end
    RecentKills = Recent
    if Who then
        for _, K in ipairs(Recent) do if K.who == Who then return false end end
        for _, K in ipairs(Recent) do          -- a kill counted from an unnamed signal just before
            if not K.who and Now - K.t <= 1.5 then K.who = Who; return false end
        end
        table.insert(RecentKills, { t = Now, who = Who })
        return true
    end
    if #Recent > 0 then return false end
    table.insert(RecentKills, { t = Now })
    return true
end

-- hunting grounds: only the death of a Behemoth of this fight ends it
local function FightDeath(Label, Who)
    local Bp = BehemothPath(Who)
    if not FightRunning() then
        -- the unnamed signal came first: the named one says which Behemoth it was
        if Label == "OnDeath" and Bp and Stats.EndedUnnamed then
            NamedDeathVisit = Visit
            if Stats.Fought[Bp] then Stats.Fought[Bp].dead = true; Stats.EndedUnnamed = nil end
        end
        return
    end
    if Label == "OnDeath" and Bp then
        NamedDeathVisit = Visit
        local F = Stats.Fought[Bp]
        if not F then
            Log("Behemoth died that was not in this fight (ignored): " .. BehemothNameOf(Bp))
            return
        end
        F.dead = true
        for P, O in pairs(Stats.Fought) do
            if not O.dead and O.t and os.clock() - O.t <= 5 then
                Log(string.format("%s died, still fighting %s", BehemothNameOf(Bp), BehemothNameOf(P)))
                return
            end
        end
        EndFight("death of " .. BehemothNameOf(Bp))
    elseif NamedDeathVisit ~= Visit and next(Stats.Fought) then
        -- no named death signal on this map (yet): the unnamed one ends it; a hit on a live one picks it up again
        if EndFight(Label) then Stats.EndedUnnamed = true end
    end
end

local function OnBehemothDeath(Label, Who)
    if Who then pcall(PartsDead, Who) end      -- its part list / health bar never comes back
    if Stats.Session and PerBehemoth[Stats.Mode] and not Stats.EndTime then pcall(FightDeath, Label, Who) end
    if Stats.Session then
        if Stats.EndTime then return end
        if IsNewKill(Who) then
            if Who and #RecentKills > 1 then Log("Second Behemoth died within 5 s: " .. Who) end
            Stats.Kills = (Stats.Kills or 0) + 1
            if Stats.Mode == "gauntlet" then pcall(RecordKill, Who and (Who:gsub("^%S+%s+", ""))) end
            Stats.LastKill = { t = os.clock(), Hits = Stats.Hits, Crits = Stats.Crits, Core = Stats.Core,
                               Part = Stats.Part, Stagger = Stats.Stagger, MaxHit = Stats.MaxHit,
                               Players = CopyPlayers(Stats.Players) }
            local Need = nil
            if Stats.Mode == "gauntlet" then
                pcall(ReadGauntletLevel)
            end
            if Stats.Mode == "escalation" then Need = EscalationKills end
            if Stats.Mode == "gauntlet" then Need = GauntletRounds end
            if Need and Stats.Kills >= Need then
                Log(string.format("Behemoth %d/%d died: %s done", Stats.Kills, Need, Stats.Place))
                StopClock("kill " .. Stats.Kills .. "/" .. Need)
                if Stats.Mode == "gauntlet" then pcall(GauntletFinish) end
            else
                local Of = Need and ("/" .. Need) or ""
                Log(string.format("Behemoth %d%s died %.1fs into %s: timer keeps running",
                    Stats.Kills, Of, Elapsed(), Stats.Place))
            end
        end
        pcall(CheckGauntletOver)        -- every death signal, also the 3 that follow the first
        return
    end
    if Stats.Mode == "trial" then return end      -- trials end with ArenaEnded
    if not StopClock(Label) then
        Log("Death signal " .. Label .. " ignored (no fight running or already stopped)")
    end
end

local DeathHooks = {
    { "/Script/Archon.ArchonBehemoth:OnDeath", "OnDeath" },
    { "/Script/Archon.ArchonSurveyComponent:ClientOnBehemothKilled", "ClientOnBehemothKilled" },
    { "/Script/Archon.HUDBehemothStateWidget:OnBehemothDeath", "HUDOnBehemothDeath" },
    { "/Script/Archon.ArchonMusicSystem:OnBehemothDeath", "MusicOnBehemothDeath" },
}
for _, H in ipairs(DeathHooks) do
    local Path, Label = H[1], H[2]
    local RegOk, RegErr = pcall(function()
        RegisterHook(Path, function(Self)
            local Who = nil
            if Label == "OnDeath" then pcall(function() Who = FullNameOf(Self:get()) end) end
            -- minions (e.g. the Host Bomber's bombers) are not Behemoths of the hunt
            if Who and string.find(Who:lower(), "minion", 1, true) then
                Log("Death of a minion ignored: " .. (Who:match("([^%.]+)$") or Who))
                return
            end
            OnBehemothDeath(Label, Who)
        end)
    end)
    if RegOk then Log("Death hook OK: " .. Label)
    else Log("Death hook FAILED: " .. Label .. " | " .. tostring(RegErr)) end
end

-- ---------------------------------------------------------------- arriving / landing / leaving
-- arrival: the game creates the new map's game state (you are still in the airship)
local NewOk = pcall(function()
    NotifyOnNewObject("/Script/Engine.GameStateBase", function(Obj)
        local HookOk, HookErr = pcall(function()
            local Map, GsClass = MapOf(FullNameOf(Obj))
            if Map and Map ~= CurrentMap and string.find(Map, "/Game/Maps/", 1, true) then
                OnArrive(Map, GsClass, Obj, "game state created")
            end
        end)
        if not HookOk then Log("Arrival error: " .. tostring(HookErr)) end
    end)
end)
Log("Arrival signal (new game state): " .. (NewOk and "OK" or "FAILED, timers start on landing"))

-- the Slayer landing on the ground (after the airship drop). Only your own character.
local GroundOk = pcall(function()
    RegisterHook("/Script/Engine.Character:OnLanded", function(Self)
        pcall(function()
            local Name = FullNameOf(Self:get()) or ""
            if not string.find(Name, "BP_PlayerCharacter_C", 1, true) then return end
            if CurrentMap and not string.find(Name, CurrentMap, 1, true) then return end
            -- only after the airship scene: landing on the ship's deck during it is not control
            if CinematicSeen and not CinematicOn then OnControl("landed") end
        end)
    end)
end)
Log("Control signal (Character:OnLanded): " .. (GroundOk and "OK" or "FAILED, first hit starts escalation / gauntlet"))

-- the airship cutscene: its end starts the gauntlet / escalation / hunt timer
local CineOk = pcall(function()
    RegisterHook("/Script/Engine.PlayerController:ClientSetCinematicMode", function(Self, A)
        pcall(function()
            local On = A:get()
            if On == true then
                CinematicSeen = true; CinematicOn = true
                if Controlled and not Stats.FirstHit then Controlled = false end   -- a scene after all: wait for its end
            elseif On == false and CinematicSeen then CinematicOn = false; OnControl("airship cutscene over") end
        end)
    end)
end)
Log("Control signal (ClientSetCinematicMode): " .. (CineOk and "OK" or "FAILED, first hit starts the timer"))

local LandOk = pcall(function()
    RegisterHook("/Script/Engine.PlayerController:ClientRestart", function(Self)
        local HookOk, HookErr = pcall(function() OnLanded(Self:get()) end)
        if not HookOk then Log("Landing error: " .. tostring(HookErr)) end
    end)
end)
Log("Landing signal (ClientRestart): " .. (LandOk and "OK" or "FAILED"))

-- leaving: the server sends you to another map
local TravelOk = pcall(function()
    RegisterHook("/Script/Engine.PlayerController:ClientTravelInternal", function()
        OnLeaving("travel")
    end)
end)
Log("Leaving signal (ClientTravelInternal): " .. (TravelOk and "OK" or "FAILED"))
pcall(function() RegisterLoadMapPreHook(function() OnLeaving("LoadMap") end) end)

-- ---------------------------------------------------------------- trials: the game's own clock
-- Trial time = time since the countdown (state 2 -> 3) minus 5 s per part break;
-- the final value comes from ArenaEnded.
local function Arg(P)
    local V = nil
    pcall(function() V = P:get() end)
    return V
end

pcall(function()
    RegisterHook("/Script/Archon.ArenaGameStateComponent:MulticastArenaStateChanged", function(Self, Old, New)
        local O, N = Arg(Old), Arg(New)
        Log(string.format("Trial state %s -> %s", tostring(O), tostring(N)))
        -- the trial's intro is over once it leaves state 1 (also if its scene end was not seen)
        if N and tonumber(N) and tonumber(N) >= 2 and not Controlled then
            Controlled = true
            Log(string.format("Control on %s (trial state %s)", tostring(Place), tostring(N)))
        end
        -- back to "not started" on the same map: the Trial was restarted (Trial Restart, F6). The meter, its clock and
        -- the part list start empty, and stay hidden until you have landed again.
        if N == 1 and Kind == "trial" then pcall(PartsRestart) end
        if N == 2 or N == 3 then pcall(PartsFightStart) end
        if N == 1 and Stats.Mode == "trial" and (Stats.FirstHit or Stats.FinalTime) then
            Reset()
            Controlled, LandedAt = false, nil
            Log(string.format("Fight #%d: the trial was restarted, timer starts with the countdown", FightNo))
            pcall(WriteJson)
        end
        if N == 3 then
            if Stats.Mode ~= "trial" or Stats.FirstHit or Stats.FinalTime then
                Kind = "trial"
                Place = "Trial"
                Reset()
            end
            Stats.FirstHit = os.clock()
            Log(string.format("Fight #%d: trial countdown, timer started", FightNo))
            pcall(WriteJson)
        end
    end)
end)
pcall(function()
    RegisterHook("/Script/Archon.ArenaGameStateComponent:MulticastUpdateTimerForPartBreak", function(Self, Seconds)
        local S = Num(Arg(Seconds))
        table.insert(PartBreakEvents, os.clock())                          -- part list in trials too
        if Stats.Mode == "trial" and not Stats.FinalTime then
            Stats.Bonus = Stats.Bonus + S
            Log(string.format("Trial part break: -%.1fs (total -%.1fs)", S, Stats.Bonus))
            pcall(WriteJson)
        end
    end)
end)
pcall(function()
    RegisterHook("/Script/Archon.ArenaGameStateComponent:MulticastArenaEnded", function(Self, FinalTime)
        local F = Arg(FinalTime)
        local Mine = Elapsed()
        StopClock("ArenaEnded")
        if type(F) == "number" and F > 0 then
            Stats.FinalTime = GameMs(F)
            Log(string.format("Trial ended: game time %.3fs (meter had %.3fs)", F, Mine))
        end
        pcall(WriteJson)
    end)
end)
Log("Trial hooks registered")


-- ---------------------------------------------------------------- gauntlet countdown
-- The game sends the countdown to every copy whenever time is added:
-- BroadcastLevelTimerToClients(time left, reason, seconds added); reason 1 = a kill (+120),
-- reason 2 = a part break (+30). The one sent with the last kill is the final result.
local LevelTimerLines = 0
pcall(function()
    RegisterHook("/Script/Archon.GauntletGameStateComponent:BroadcastLevelTimerToClients", function(Self, Left, Reason, Added)
        local L, R, A = tonumber(Arg(Left)), tonumber(Arg(Reason)), tonumber(Arg(Added))
        if not L then return end
        LastLevelTimer = { left = L, reason = R, delta = A, at = os.clock() }
        TimerSeenVisit = Visit
        if R == 1 and Stats.Mode == "gauntlet" then pcall(KillBroadcast, LastLevelTimer) end
        if R == 2 then table.insert(PartBreakEvents, os.clock()) end      -- which part it was is found below
        if LevelTimerLines < 40 then
            LevelTimerLines = LevelTimerLines + 1
            Log(string.format("Gauntlet countdown: %.3fs left (+%s, reason %s)", L, tostring(A), tostring(R)))
        end
        if Stats.Mode == "gauntlet" and Stats.Session and Stats.EndTime and R == 1
           and os.clock() - Stats.EndTime <= 3 and not Stats.CountdownFromGame then
            Stats.CountdownFromGame = true
            SetGauntletFinal(L, "game countdown, sent with the last kill")
        end
    end)
    Log("Gauntlet countdown hook registered")
end)

-- ---------------------------------------------------------------- part breaks (gauntlet)
-- GauntletGameModeComponent:OnPlayerBrokeBehemothPartAuth runs once per break in the
-- server copy. Who broke it: from its arguments if they lead to a PlayerState, else the
-- last Slayer who hit within 3 s. The counts go to breaks.txt for your game's copy.
local BreaksPath = Data .. "/breaks.txt"
BreaksFromHere = false
local function NameOf(O)
    local N = nil
    for _, F in ipairs({
        function() return O.PlayerNamePrivate:ToString() end,
        function() return O.PlayerState.PlayerNamePrivate:ToString() end,
        function() return O.Pawn.PlayerState.PlayerNamePrivate:ToString() end,
        function() return O.Instigator.PlayerState.PlayerNamePrivate:ToString() end,
    }) do
        local Ok, V = pcall(F)
        if Ok and type(V) == "string" and V ~= "" then N = V; break end
    end
    return N
end
local function WriteBreaks()
    local Parts = {}
    for _, P in pairs(Stats.Players or {}) do
        if (P.Breaks or 0) > 0 then table.insert(Parts, string.format("%d\t%s\t%d", os.time(), P.Name, P.Breaks)) end
    end
    local F = io.open(BreaksPath, "w")
    if F then F:write(table.concat(Parts, "\n") .. "\n"); F:close() end
end
pcall(function()
    RegisterHook("/Script/Archon.GauntletGameModeComponent:OnPlayerBrokeBehemothPartAuth", function(Self, A, B)
        if Stats.Mode ~= "gauntlet" or not Stats.Session then return end
        BreaksFromHere = true
        local Oa, Ob = nil, nil
        pcall(function() Oa = A:get() end)
        pcall(function() Ob = B:get() end)
        local Who = (Oa and NameOf(Oa)) or (Ob and NameOf(Ob))
        local How = "from the game"
        if not Who then
            local H = LastHitAny
            if H and os.clock() - H.t <= 3 then Who, How = H.who, "last hitter" end
        end
        if not Who then return end
        for _, T in ipairs({ Stats, Stats.LastKill }) do
            if T then
                AddToRoster(T, Who)
                T.Players[Who].Breaks = (T.Players[Who].Breaks or 0) + 1
            end
        end
        pcall(WriteBreaks)
    end)
    Log("Part break hook registered")
end)

-- file updater: your game's copy takes the break counts the server copy wrote
local function PickUpBreaks()
    if BreaksFromHere or Stats.Mode ~= "gauntlet" or not Stats.Session or not Stats.StartWall then return end
    local F = io.open(BreaksPath, "r")
    if not F then return end
    for Line in F:lines() do
        local Ts, Name, Count = Line:match("^(%d+)\t(.-)\t(%d+)$")
        Ts, Count = tonumber(Ts), tonumber(Count)
        if Ts and Count and Ts >= Stats.StartWall then
            for _, T in ipairs({ Stats, Stats.LastKill }) do
                if T then
                    AddToRoster(T, Name)
                    T.Players[Name].Breaks = Count
                end
            end
        end
    end
    F:close()
end

-- hunting grounds: the game's own "this Behemoth is in combat" flag (InCombat on the Behemoth, the
-- same on your game's copy as on the server) starts the Behemoth fight. Only that one flag is read, on
-- the Behemoths the game made on this map (searching through all objects instead makes the game stutter).
Behemoths = {}                -- actor path -> object (every Behemoth the game made)
BehemothMaps = {}             -- maps on which the game's Behemoths are known
DeadBehemoths = {}            -- known ones that are gone (their last hits / death signal still count)
local function KnowBehemoth(Bp, Obj)
    Behemoths[Bp] = Obj
    BehemothMaps[Bp:match("^(.-):") or ""] = true
end
local CombatVals = {}         -- actor path -> last InCombat
local CombatLines = 0
local LastProbe = -10
pcall(function()
    NotifyOnNewObject("/Script/Archon.ArchonBehemoth", function(Obj)
        pcall(function()
            NoFilter = true
            local Bp = BehemothPath(FullNameOf(Obj))
            NoFilter = false
            if Bp then KnowBehemoth(Bp, Obj) end
        end)
    end)
end)
function CombatProbe()
    if Role ~= "client" or not (PerBehemoth[Kind] and CurrentMap and Stats.Session and not Stats.EndTime) then return end
    local Now = os.clock()
    if Now - LastProbe < 0.5 then return end
    LastProbe = Now
    if next(Behemoths) == nil and ScannedVisit ~= Visit then
        ScannedVisit = Visit         -- once per map, if none was announced: look for them
        NoFilter = true
        for _, B in ipairs(LiveObjects("ArchonBehemoth", CurrentMap)) do
            local Bp = BehemothPath(FullNameOf(B))
            if Bp then KnowBehemoth(Bp, B) end
        end
        NoFilter = false
    end
    for Bp, B in pairs(Behemoths) do
        local Valid = false
        pcall(function() Valid = B:IsValid() end)
        if not Valid or not Bp:find(CurrentMap, 1, true) then
            Behemoths[Bp] = nil
            DeadBehemoths[Bp] = true
            CombatVals[Bp] = nil
        else
            local V = nil
            pcall(function() V = B.InCombat end)
            if type(V) == "boolean" and V ~= CombatVals[Bp] then
                local Old = CombatVals[Bp]
                CombatVals[Bp] = V
                if (Old ~= nil or V) and CombatLines < 60 then
                    CombatLines = CombatLines + 1
                    Log(string.format("%s InCombat = %s (%.1fs into the hunt)", BehemothNameOf(Bp), tostring(V), Elapsed()))
                end
                if V then Engage(Bp, "the game: " .. BehemothNameOf(Bp) .. " is in combat")
                elseif Stats.Fought[Bp] then Disengage(BehemothNameOf(Bp) .. " out of combat") end
            end
        end
    end
end

-- ---------------------------------------------------------------- file writer
-- All of this runs on the game thread, from the Slayers' tick below. UE4SS 3.0.1 cannot
-- run one mod's Lua on two threads at once: a LoopAsync doing this work while the hooks
-- ran on the game thread crashed the game ("lock not owned", 0xC0000264).
local ResetWanted = false
local function F3Reset()
    local WasSession = Stats.Session and not Stats.EndTime
    local SessionMap = Stats.SessionMap
    LoadPlaces()                             -- also re-reads places.txt
    if CurrentMap then Place = PlaceName(CurrentMap, Kind) end
    Reset()
    if WasSession then
        Stats.Session = true
        Stats.SessionMap = SessionMap
        Stats.FirstHit = os.clock()          -- restart the timer from now
    end
    Log(string.format("F3: stats reset (now fight #%d), places.txt re-read", FightNo))
end

local CleanAt = 0
function UpdateFiles()
    if ResetWanted then ResetWanted = false; pcall(F3Reset) end
    -- backup leave check: the map's game state is gone. This is the one check that
    -- catches every map change; it only asks whether the object still exists.
    if CachedGameState and Stats.FirstHit and not Stats.EndTime then
        local Alive = false
        pcall(function() Alive = CachedGameState:IsValid() end)
        if not Alive then OnLeaving("game state gone") end
    end
    pcall(FlushLog)
    pcall(PickUpGauntletTime)
    pcall(PickUpGauntletInfo)
    pcall(PickUpBreaks)
    pcall(PickUpMyName)
    pcall(PickUpBossParts)
    local Now = os.clock()
    if Now - CleanAt >= 60 then CleanAt = Now; pcall(CleanCopiesLater) end     -- once a minute
    pcall(WriteJson)
end

-- between two full updates: only the Behemoth's health and parts, and only when they changed
local BossTextSeen = nil
function UpdateBoss()
    if Role ~= "client" or not CurrentMap or Kind == "hub" then return end
    local F = io.open(BossPartsPath, "r")
    if not F then return end
    F:read("*l")
    local J = F:read("*l")
    F:close()
    if not J or J == BossTextSeen then return end
    BossTextSeen = J
    pcall(PickUpBossParts)
    pcall(WriteJson)
end

-- party list and file writer: on the game thread from the Slayers' tick (ExecuteInGameThread
-- does not run in this game). The class loads with the first map, so keep trying until then.
local TickHooked = false
local FilesAt = -1
local BossAt = -1
pcall(function()
    LoopAsync(1000, function()
        if TickHooked then return true end
        pcall(function()
            RegisterHook("/Game/Blueprints/BP_PlayerCharacter.BP_PlayerCharacter_C:ReceiveTick", function()
                pcall(ReadRoster)
                pcall(ReadLevelEarly)
                pcall(CombatProbe)
                local Now = os.clock()
                if Now - FilesAt >= 0.25 or Now < FilesAt then FilesAt = Now; BossAt = Now; pcall(UpdateFiles)
                elseif Now - BossAt >= 0.1 then BossAt = Now; pcall(UpdateBoss) end
            end)
            TickHooked = true
            Log("Party reader and file updater started")
        end)
        return TickHooked
    end)
end)

pcall(WriteJson)

-- F3 only asks; the reset itself runs in the tick, on the game thread
RegisterKeyBindAsync(Key.F3, {}, function() ResetWanted = true end)
