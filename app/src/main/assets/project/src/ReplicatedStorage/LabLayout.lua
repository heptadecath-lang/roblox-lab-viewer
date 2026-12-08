-- LabLayout (ModuleScript) -> ReplicatedStorage/LabLayout
-- Единый конфиг локации X-18 / X-16. Все размеры в studs.
-- Оси: X — восток, Z — юг, Y — вверх. Верх пола на Y = 0.
-- Схема и таблицы: docs/MAP.md

local Layout = {}

Layout.WALL = 2        -- толщина стен / пола / потолка
Layout.DOOR_W = 8      -- ширина проёма
Layout.DOOR_H = 10     -- высота проёма

-- Интерьеры комнат (по внутренним граням)
Layout.Rooms = {
	Entrance = { x0 = -12, x1 = 12,  z0 = -12, z1 = 12,  h = 14 },
	Corridor = { x0 = 14,  x1 = 94,  z0 = -6,  z1 = 6,   h = 12 },
	Hall     = { x0 = 96,  x1 = 156, z0 = -30, z1 = 30,  h = 24 },
	Lab      = { x0 = 104, x1 = 148, z0 = -72, z1 = -32, h = 16 },
	Server   = { x0 = 158, x1 = 194, z0 = -14, z1 = 14,  h = 12 },
	Exit     = { x0 = 116, x1 = 136, z0 = 32,  z1 = 56,  h = 14 },
}

-- Порядок постройки: сначала самые высокие, чтобы общие стены были нужной высоты
Layout.BuildOrder = { "Hall", "Lab", "Entrance", "Exit", "Server", "Corridor" }

-- Двери. axis = "X": стена стоит поперёк оси X (идёт вдоль Z); axis = "Z": стена идёт вдоль X.
-- code = nil -> открывается без кода.
Layout.Doors = {
	{ id = "D1", x = 13,  z = 0,   axis = "X", code = nil,    label = "Вход" },
	{ id = "D2", x = 95,  z = 0,   axis = "X", code = nil,    label = "Главный зал" },
	{ id = "D3", x = 126, z = -31, axis = "Z", code = "1986", label = "Лаборатория" },
	{ id = "D4", x = 157, z = 0,   axis = "X", code = "0426", label = "Серверная" },
	{ id = "D5", x = 126, z = 31,  axis = "Z", code = "2604", label = "Выход" },
}

-- Лампы: { x, z } на потолке каждой комнаты
local function corridorLamps()
	local t = {}
	for i = 0, 7 do
		table.insert(t, { 20 + i * 10, 0 })
	end
	return t
end

Layout.Lamps = {
	Entrance = { { -6, 0 }, { 6, 0 } },
	Corridor = corridorLamps(),
	Hall     = { { 106, -18 }, { 126, -18 }, { 146, -18 }, { 106, 18 }, { 126, 18 }, { 146, 18 } },
	Lab      = { { 114, -62 }, { 126, -62 }, { 138, -62 }, { 114, -42 }, { 126, -42 }, { 138, -42 } },
	Server   = { { 166, -8 }, { 186, -8 }, { 166, 8 }, { 186, 8 } },
	Exit     = { { 126, 38 }, { 126, 50 } },
}

Layout.LampFlickerChance = 0.45  -- доля мигающих ламп
Layout.LampDeadChance = 0.15     -- доля мёртвых ламп
Layout.LampSeed = 1986           -- чтобы распределение было одинаковым при каждом запуске

-- Столы. doc = текст документа (читается на столе)
Layout.Tables = {
	{ room = "Entrance", x = -8,  z = -8,  doc = "ЖУРНАЛ ДЕЖУРСТВА\nСмена 3. Связи с X-16 нет.\nНе выходить без разрешения." },
	{ room = "Hall",     x = 108, z = 22,  doc = "КОД ЛАБОРАТОРИИ\n1986" },
	{ room = "Lab",      x = 114, z = -66, doc = "КОД СЕРВЕРНОЙ\n0426" },
	{ room = "Lab",      x = 138, z = -66, doc = nil },
	{ room = "Server",   x = 186, z = 10,  doc = "КОД ВЫХОДА\n2604" },
}

-- Аномальные зоны
Layout.Anomalies = {
	{ id = "Electra", kind = "electra", x = 110, z = -12, r = 8, damage = 20, period = 4 },
	{ id = "Fry",     kind = "fry",     x = 140, z = 14,  r = 7, damage = 6 },   -- урон в секунду
	{ id = "Fog",     kind = "slow",    x = 126, z = -52, r = 9, speed = 6 },    -- WalkSpeed внутри зоны
}

-- Спавн игрока (комната Entrance, смотрит на восток к двери D1)
Layout.Spawn = { x = -6, z = 4 }

-- Зона выхода (в дальнем конце комнаты Exit)
Layout.ExitZone = { x = 126, z = 52, sx = 12, sz = 3 }

-- Освещение и туман
Layout.Lighting = {
	Ambient = Color3.fromRGB(6, 7, 8),
	OutdoorAmbient = Color3.fromRGB(0, 0, 0),
	Brightness = 0,
	ClockTime = 0,
	EnvironmentDiffuseScale = 0,
	EnvironmentSpecularScale = 0,
	FogColor = Color3.fromRGB(12, 16, 14),
	FogStart = 8,
	FogEnd = 90,
}

-- Звуки. rbxasset:// — встроенные в движок. Свои звуки: загрузите аудио в Roblox
-- и вставьте "rbxassetid://ЧИСЛО". Пустая строка = звук отключён.
Layout.Sounds = {
	Footstep = "rbxasset://sounds/action_footsteps_plastic.mp3",
	DoorOpen = "rbxasset://sounds/switch.mp3",
	DoorDenied = "rbxasset://sounds/electronicpingshort.wav",
	CodeOk = "rbxasset://sounds/electronicpingshort.wav",
	Hum = "",   -- гул вентиляции / ламп (зацикленный). Нужен свой ассет
	Drip = "",  -- капли воды (зацикленный). Нужен свой ассет
}

return Layout
