-- BuildLab (Script) -> ServerScriptService/BuildLab
-- Строит локацию X-18 / X-16 из Part'ов по конфигу ReplicatedStorage/LabLayout.
-- Результат: Workspace/StalkerLab (Shell, Doors, Lamps, Props, Decor).
-- Остальные скрипты (свет, двери, звук, аномалии) ждут появления Workspace/StalkerLab.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")
local CollectionService = game:GetService("CollectionService")

local Layout = require(ReplicatedStorage:WaitForChild("LabLayout"))
local W = Layout.WALL
local DW, DH = Layout.DOOR_W, Layout.DOOR_H

local old = Workspace:FindFirstChild("StalkerLab")
if old then
	old:Destroy()
end

local lab = Instance.new("Folder")
lab.Name = "StalkerLab"
local function makeFolder(name)
	local f = Instance.new("Folder")
	f.Name = name
	f.Parent = lab
	return f
end
local Shell = makeFolder("Shell")
local Doors = makeFolder("Doors")
local Lamps = makeFolder("Lamps")
local Props = makeFolder("Props")
local Decor = makeFolder("Decor")

local C = {
	concrete = Color3.fromRGB(88, 90, 86),
	floor = Color3.fromRGB(66, 68, 66),
	tileFloor = Color3.fromRGB(112, 118, 116),
	crack = Color3.fromRGB(22, 22, 22),
	tile = Color3.fromRGB(128, 133, 130),
	rust = Color3.fromRGB(112, 62, 38),
	metal = Color3.fromRGB(48, 52, 54),
	door = Color3.fromRGB(74, 70, 60),
	wood = Color3.fromRGB(86, 64, 42),
	paper = Color3.fromRGB(205, 196, 170),
	barrel = Color3.fromRGB(125, 52, 36),
	glass = Color3.fromRGB(70, 120, 90),
}

local rng = Random.new(Layout.LampSeed)

local function newPart(parent, name, size, cf, color, material)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.CFrame = cf
	p.Color = color
	p.Material = material or Enum.Material.Concrete
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = parent
	return p
end

local function box(parent, name, x0, y0, z0, x1, y1, z1, color, material)
	return newPart(
		parent,
		name,
		Vector3.new(x1 - x0, y1 - y0, z1 - z0),
		CFrame.new((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
		color,
		material
	)
end

local function cylinder(parent, name, axis, length, diameter, center, color, material)
	-- axis: "X" | "Y" | "Z" — вдоль какой оси идёт цилиндр
	local p = newPart(parent, name, Vector3.new(length, diameter, diameter), CFrame.new(center), color, material)
	p.Shape = Enum.PartType.Cylinder
	if axis == "Z" then
		p.CFrame = CFrame.new(center) * CFrame.Angles(0, math.pi / 2, 0)
	elseif axis == "Y" then
		p.CFrame = CFrame.new(center) * CFrame.Angles(0, 0, math.pi / 2)
	end
	return p
end

------------------------------------------------------------------ СТЕНЫ / ПОЛ / ПОТОЛОК
local wallRects = {}
local function addWallRect(rect)
	for _, e in wallRects do
		if e.axis == rect.axis and e.c0 == rect.c0 and e.c1 == rect.c1
			and e.a0 <= rect.a0 and e.a1 >= rect.a1 and e.h >= rect.h then
			return -- такая стена (или выше и шире) уже есть
		end
	end
	table.insert(wallRects, rect)
end

for _, name in Layout.BuildOrder do
	local r = Layout.Rooms[name]
	addWallRect({ axis = "X", c0 = r.x0 - W, c1 = r.x0, a0 = r.z0 - W, a1 = r.z1 + W, h = r.h })
	addWallRect({ axis = "X", c0 = r.x1, c1 = r.x1 + W, a0 = r.z0 - W, a1 = r.z1 + W, h = r.h })
	addWallRect({ axis = "Z", c0 = r.z0 - W, c1 = r.z0, a0 = r.x0, a1 = r.x1, h = r.h })
	addWallRect({ axis = "Z", c0 = r.z1, c1 = r.z1 + W, a0 = r.x0, a1 = r.x1, h = r.h })

	local floorColor = (name == "Lab" or name == "Hall") and C.tileFloor or C.floor
	local floorMat = (name == "Lab" or name == "Hall") and Enum.Material.Slate or Enum.Material.Concrete
	box(Shell, "Floor_" .. name, r.x0, -W, r.z0, r.x1, 0, r.z1, floorColor, floorMat)
	box(Shell, "Ceiling_" .. name, r.x0, r.h, r.z0, r.x1, r.h + W, r.z1, C.concrete)
end

local function doorOffsetsOnRect(rect)
	local list = {}
	for _, d in Layout.Doors do
		if d.axis == rect.axis then
			local c = (rect.axis == "X") and d.x or d.z
			local a = (rect.axis == "X") and d.z or d.x
			if c > rect.c0 and c < rect.c1 and a > rect.a0 and a < rect.a1 then
				table.insert(list, a)
			end
		end
	end
	table.sort(list)
	return list
end

local function wallBox(rect, a0, a1, y0, y1, name)
	if a1 - a0 < 0.001 or y1 - y0 < 0.001 then
		return
	end
	local shade = rng:NextInteger(-6, 6)
	local color = Color3.fromRGB(88 + shade, 90 + shade, 86 + shade)
	if rect.axis == "X" then
		box(Shell, name, rect.c0, y0, a0, rect.c1, y1, a1, color)
	else
		box(Shell, name, a0, y0, rect.c0, a1, y1, rect.c1, color)
	end
end

for _, rect in wallRects do
	local top = rect.h + W
	local cursor = rect.a0
	for _, a in doorOffsetsOnRect(rect) do
		local o0, o1 = a - DW / 2, a + DW / 2
		wallBox(rect, cursor, o0, -W, top, "Wall")
		wallBox(rect, o0, o1, DH, top, "Lintel")
		cursor = o1
	end
	wallBox(rect, cursor, rect.a1, -W, top, "Wall")
end

------------------------------------------------------------------ ДВЕРИ
local function makeKeypad(d, side)
	local off = side * (W / 2 + 0.2)
	local a = DW / 2 + 1
	local pos, size, sPos, sSize
	if d.axis == "X" then
		pos = Vector3.new(d.x + off, 4, d.z + a)
		size = Vector3.new(0.4, 1.6, 1.2)
		sPos = Vector3.new(d.x + off + side * 0.25, 4.3, d.z + a)
		sSize = Vector3.new(0.1, 0.5, 0.8)
	else
		pos = Vector3.new(d.x + a, 4, d.z + off)
		size = Vector3.new(1.2, 1.6, 0.4)
		sPos = Vector3.new(d.x + a, 4.3, d.z + off + side * 0.25)
		sSize = Vector3.new(0.8, 0.5, 0.1)
	end
	local tag = side < 0 and "A" or "B"
	local pad = newPart(Doors, ("Keypad_%s_%s"):format(d.id, tag), size, CFrame.new(pos), C.metal, Enum.Material.Metal)
	pad.CanCollide = false
	local screen = newPart(Doors, ("Screen_%s_%s"):format(d.id, tag), sSize, CFrame.new(sPos),
		d.code and Color3.fromRGB(190, 30, 20) or Color3.fromRGB(190, 140, 20), Enum.Material.Neon)
	screen.CanCollide = false
	screen:SetAttribute("DoorId", d.id)
	CollectionService:AddTag(screen, "DoorScreen")

	local pp = Instance.new("ProximityPrompt")
	pp.Name = "DoorPrompt"
	pp.ActionText = d.code and "Ввести код" or "Открыть"
	pp.ObjectText = d.label
	pp.HoldDuration = 0.2
	pp.MaxActivationDistance = 9
	pp.RequiresLineOfSight = false
	pp:SetAttribute("DoorId", d.id)
	pp.Parent = pad
end

for _, d in Layout.Doors do
	local m = Instance.new("Model")
	m.Name = "Door_" .. d.id
	local size = (d.axis == "X") and Vector3.new(1, DH, DW) or Vector3.new(DW, DH, 1)
	local panel = newPart(m, "Panel", size, CFrame.new(d.x, DH / 2, d.z), C.door, Enum.Material.CorrodedMetal)
	m.PrimaryPart = panel
	m:SetAttribute("DoorId", d.id)
	m:SetAttribute("Code", d.code or "")
	m:SetAttribute("Axis", d.axis)
	m:SetAttribute("Label", d.label)
	m:SetAttribute("IsOpen", false)
	m.Parent = Doors

	-- рама
	local jambA, jambB, lintel
	if d.axis == "X" then
		jambA = newPart(Doors, "Frame_" .. d.id, Vector3.new(W + 0.6, DH, 0.5), CFrame.new(d.x, DH / 2, d.z - DW / 2 - 0.25), C.metal, Enum.Material.Metal)
		jambB = newPart(Doors, "Frame_" .. d.id, Vector3.new(W + 0.6, DH, 0.5), CFrame.new(d.x, DH / 2, d.z + DW / 2 + 0.25), C.metal, Enum.Material.Metal)
		lintel = newPart(Doors, "Frame_" .. d.id, Vector3.new(W + 0.6, 0.5, DW + 1), CFrame.new(d.x, DH + 0.25, d.z), C.metal, Enum.Material.Metal)
	else
		jambA = newPart(Doors, "Frame_" .. d.id, Vector3.new(0.5, DH, W + 0.6), CFrame.new(d.x - DW / 2 - 0.25, DH / 2, d.z), C.metal, Enum.Material.Metal)
		jambB = newPart(Doors, "Frame_" .. d.id, Vector3.new(0.5, DH, W + 0.6), CFrame.new(d.x + DW / 2 + 0.25, DH / 2, d.z), C.metal, Enum.Material.Metal)
		lintel = newPart(Doors, "Frame_" .. d.id, Vector3.new(DW + 1, 0.5, W + 0.6), CFrame.new(d.x, DH + 0.25, d.z), C.metal, Enum.Material.Metal)
	end

	-- порог (пол под проёмом)
	if d.axis == "X" then
		box(Shell, "Threshold_" .. d.id, d.x - W / 2, -W, d.z - DW / 2, d.x + W / 2, 0, d.z + DW / 2, C.floor)
	else
		box(Shell, "Threshold_" .. d.id, d.x - DW / 2, -W, d.z - W / 2, d.x + DW / 2, 0, d.z + W / 2, C.floor)
	end

	makeKeypad(d, -1)
	makeKeypad(d, 1)
end

------------------------------------------------------------------ ЛАМПЫ
for _, roomName in Layout.BuildOrder do
	local r = Layout.Rooms[roomName]
	for i, pos in Layout.Lamps[roomName] do
		local roll = rng:NextNumber()
		local state = "steady"
		if roll < Layout.LampDeadChance then
			state = "dead"
		elseif roll < Layout.LampDeadChance + Layout.LampFlickerChance then
			state = "flicker"
		end
		if roomName == "Entrance" and i == 1 then
			state = "steady" -- у спавна всегда есть хоть какой-то свет
		end

		local m = Instance.new("Model")
		m.Name = ("Lamp_%s_%d"):format(roomName, i)
		local housing = newPart(m, "Housing", Vector3.new(4, 0.5, 1.2), CFrame.new(pos[1], r.h - 0.25, pos[2]), C.metal, Enum.Material.Metal)
		local bulb = newPart(m, "Bulb", Vector3.new(3.4, 0.2, 0.8), CFrame.new(pos[1], r.h - 0.6, pos[2]),
			Color3.fromRGB(255, 236, 190), state == "dead" and Enum.Material.SmoothPlastic or Enum.Material.Neon)
		bulb.CanCollide = false
		if state == "dead" then
			bulb.Color = Color3.fromRGB(40, 40, 38)
		end

		local light = Instance.new("PointLight")
		light.Name = "Light"
		light.Color = Color3.fromRGB(255, 222, 170)
		light.Range = math.clamp(r.h * 1.6, 18, 34)
		light.Brightness = 1.4
		light.Enabled = state ~= "dead"
		light.Parent = bulb

		m.PrimaryPart = housing
		m:SetAttribute("State", state)
		m:SetAttribute("BaseBrightness", light.Brightness)
		CollectionService:AddTag(m, "LabLamp")
		m.Parent = Lamps
	end
end

------------------------------------------------------------------ ТРУБЫ
local function pipe(axis, a0, a1, p, q, d, name)
	-- X: идёт по x от a0 до a1 на высоте p, z = q
	-- Z: идёт по z от a0 до a1 при x = p, высота q
	-- Y: идёт по y от a0 до a1 при x = p, z = q
	local len, mid = a1 - a0, (a0 + a1) / 2
	local center
	if axis == "X" then
		center = Vector3.new(mid, p, q)
	elseif axis == "Z" then
		center = Vector3.new(p, q, mid)
	else
		center = Vector3.new(p, mid, q)
	end
	local part = cylinder(Props, name or "Pipe", axis, len, d, center, C.rust, Enum.Material.CorrodedMetal)
	part.CanCollide = false
	-- фланцы
	local t = a0 + 4
	while t < a1 - 1 do
		local c
		if axis == "X" then
			c = Vector3.new(t, p, q)
		elseif axis == "Z" then
			c = Vector3.new(p, q, t)
		else
			c = Vector3.new(p, t, q)
		end
		local ring = cylinder(Props, "PipeRing", axis, 0.5, d + 0.4, c, C.metal, Enum.Material.Metal)
		ring.CanCollide = false
		t += 12
	end
	return part
end

-- Коридор: две толстые трубы и кабель
pipe("X", 14, 94, 9.2, -5.0, 1.0, "Pipe_Corridor")
pipe("X", 14, 94, 9.2, 5.0, 1.0, "Pipe_Corridor")
pipe("X", 14, 94, 7.4, -5.3, 0.5, "Cable_Corridor")
-- Вход
pipe("X", -12, 12, 11, -11, 0.9, "Pipe_Entrance")
pipe("Z", -12, 12, 11, 11, 0.9, "Pipe_Entrance")
-- Главный зал: магистрали под потолком
pipe("X", 96, 156, 20, -26, 1.6, "Pipe_Hall")
pipe("X", 96, 156, 20, 26, 1.6, "Pipe_Hall")
pipe("Z", -30, 30, 100, 17, 1.2, "Pipe_Hall")
-- Лаборатория
pipe("X", 104, 148, 13, -70, 1.2, "Pipe_Lab")
pipe("Z", -72, -32, 146, 13, 1.0, "Pipe_Lab")
-- Серверная: кабельные магистрали
pipe("X", 158, 194, 10, -8, 0.7, "Cable_Server")
pipe("X", 158, 194, 10, 6, 0.7, "Cable_Server")
-- Выход
pipe("Z", 32, 56, 118, 11, 0.9, "Pipe_Exit")

------------------------------------------------------------------ ПРОПЫ
local function barrel(x, z)
	local p = cylinder(Props, "Barrel", "Y", 4, 2.4, Vector3.new(x, 2, z), C.barrel, Enum.Material.Metal)
	return p
end

local function crate(x, z, s)
	s = s or 3
	local p = newPart(Props, "Crate", Vector3.new(s, s, s), CFrame.new(x, s / 2, z) * CFrame.Angles(0, math.rad(rng:NextInteger(0, 90)), 0), C.wood, Enum.Material.WoodPlanks)
	return p
end

-- Столы и документы
for _, t in Layout.Tables do
	local m = Instance.new("Model")
	m.Name = "Table"
	m.Parent = Props
	newPart(m, "Top", Vector3.new(6, 0.4, 3), CFrame.new(t.x, 3, t.z), C.wood, Enum.Material.WoodPlanks)
	for _, dx in { -2.6, 2.6 } do
		for _, dz in { -1.2, 1.2 } do
			newPart(m, "Leg", Vector3.new(0.4, 2.8, 0.4), CFrame.new(t.x + dx, 1.4, t.z + dz), C.metal, Enum.Material.Metal)
		end
	end
	if t.doc then
		local paper = newPart(m, "Document", Vector3.new(2.6, 0.05, 2.2), CFrame.new(t.x, 3.225, t.z), C.paper, Enum.Material.SmoothPlastic)
		paper.CanCollide = false
		local gui = Instance.new("SurfaceGui")
		gui.Face = Enum.NormalId.Top
		gui.LightInfluence = 0.7
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
		gui.PixelsPerStud = 60
		gui.Parent = paper
		local lbl = Instance.new("TextLabel")
		lbl.Size = UDim2.fromScale(1, 1)
		lbl.BackgroundTransparency = 1
		lbl.Text = t.doc
		lbl.TextColor3 = Color3.fromRGB(25, 22, 20)
		lbl.TextScaled = true
		lbl.Font = Enum.Font.Code
		lbl.Parent = gui
	end
end

-- Вход: заваренный шлюз на западной стене, ящики
do
	local hatch = newPart(Props, "SealedHatch", Vector3.new(0.6, 10, 8), CFrame.new(-11.7, 5, 0), C.metal, Enum.Material.CorrodedMetal)
	local gui = Instance.new("SurfaceGui")
	gui.Face = Enum.NormalId.Right
	gui.LightInfluence = 0.8
	gui.Parent = hatch
	local lbl = Instance.new("TextLabel")
	lbl.Size = UDim2.fromScale(1, 0.2)
	lbl.Position = UDim2.fromScale(0, 0.4)
	lbl.BackgroundTransparency = 1
	lbl.Text = "ШЛЮЗ ЗАБЛОКИРОВАН"
	lbl.TextColor3 = Color3.fromRGB(170, 40, 30)
	lbl.TextScaled = true
	lbl.Font = Enum.Font.Code
	lbl.Parent = gui
	crate(9.5, -9.5)
	crate(9.5, -6.2, 2.4)
	barrel(-10, 9.5)
end

-- Главный зал: колонны с трубами, бочки
for _, p in { { 116, -6 }, { 136, -6 }, { 116, 6 }, { 136, 6 } } do
	box(Props, "Pillar", p[1] - 2, 0, p[2] - 2, p[1] + 2, 24, p[2] + 2, C.concrete)
	pipe("Y", 0, 24, p[1] + 2.6, p[2], 0.8, "Pipe_Pillar")
end
for _, p in { { 150, -26 }, { 152.5, -24 }, { 100, 26 }, { 102.5, 27 } } do
	barrel(p[1], p[2])
end
crate(150, 26)
crate(147, 27, 2.4)

-- Лаборатория: стойка вдоль северной стены, криокапсулы
box(Props, "LabCounter", 108, 0, -71.7, 144, 3, -69.3, C.metal)
box(Props, "LabCounterTop", 107.6, 3, -72, 144.4, 3.3, -69, C.tile)
for _, z in { -60, -52, -44 } do
	box(Props, "TankBase", 106, 0, z - 2, 110, 1, z + 2, C.metal)
	box(Props, "TankCap", 106, 10, z - 2, 110, 11, z + 2, C.metal)
	local glass = cylinder(Props, "TankGlass", "Y", 9, 3.4, Vector3.new(108, 5.5, z), C.glass, Enum.Material.Glass)
	glass.Transparency = 0.55
	local specimen = cylinder(Props, "TankSpecimen", "Y", 6, 1.2, Vector3.new(108, 5, z), Color3.fromRGB(20, 30, 20), Enum.Material.Slate)
	specimen.CanCollide = false
end

-- Серверная: стойки со светодиодами
local ledColors = { Color3.fromRGB(40, 220, 60), Color3.fromRGB(230, 40, 30), Color3.fromRGB(240, 170, 20) }
local function rack(x, z)
	newPart(Props, "ServerRack", Vector3.new(3, 8, 3), CFrame.new(x, 4, z), C.metal, Enum.Material.Metal)
	for _, y in { 2.5, 4, 5.5 } do
		for _, dx in { -0.8, 0, 0.8 } do
			local led = newPart(Props, "LED", Vector3.new(0.25, 0.25, 0.1), CFrame.new(x + dx, y, z + 1.55), ledColors[rng:NextInteger(1, 3)], Enum.Material.Neon)
			led.CanCollide = false
		end
	end
end
for i = 0, 6 do
	rack(164 + 4 * i, -12.5)
end
for i = 0, 4 do
	rack(164 + 4 * i, -4)
end

-- Выход: светящаяся дверь на южной стене
do
	local r = Layout.Rooms.Exit
	local exitDoor = newPart(Props, "ExitDoorGlow", Vector3.new(10, 10, 0.3), CFrame.new(Layout.ExitZone.x, 5, r.z1 - 0.15),
		Color3.fromRGB(190, 215, 185), Enum.Material.Neon)
	exitDoor.CanCollide = false
	local light = Instance.new("PointLight")
	light.Color = Color3.fromRGB(190, 230, 190)
	light.Range = 22
	light.Brightness = 1.6
	light.Parent = exitDoor
	barrel(118, 36)
	crate(134, 36, 2.4)
end

------------------------------------------------------------------ РАЗБИТАЯ ПЛИТКА И ТРЕЩИНЫ
for _, name in Layout.BuildOrder do
	local r = Layout.Rooms[name]
	local area = (r.x1 - r.x0) * (r.z1 - r.z0)
	for _ = 1, math.floor(area / 40) do
		local x = rng:NextNumber(r.x0 + 1, r.x1 - 1)
		local z = rng:NextNumber(r.z0 + 1, r.z1 - 1)
		local ang = math.rad(rng:NextInteger(0, 179))
		local p
		if rng:NextNumber() < 0.5 then
			p = newPart(Decor, "Crack", Vector3.new(rng:NextNumber(1.5, 6), 0.05, rng:NextNumber(0.15, 0.4)),
				CFrame.new(x, 0.03, z) * CFrame.Angles(0, ang, 0), C.crack, Enum.Material.Slate)
		else
			local tilt = CFrame.Angles(math.rad(rng:NextNumber(-8, 8)), ang, math.rad(rng:NextNumber(-8, 8)))
			p = newPart(Decor, "TileShard", Vector3.new(rng:NextNumber(0.8, 2.2), 0.12, rng:NextNumber(0.8, 2.2)),
				CFrame.new(x, 0.1, z) * tilt, C.tile, Enum.Material.Slate)
		end
		p.CanCollide = false
		p.CastShadow = false
	end
end

lab.Parent = Workspace
lab:SetAttribute("Built", true)
print(("[StalkerLab] построено объектов: %d"):format(#lab:GetDescendants()))
