-- Anomalies (Script) -> ServerScriptService/Anomalies
-- Аномальные зоны из LabLayout.Anomalies:
--   electra — раз в `period` секунд вспышка и удар током (damage) всем внутри радиуса
--   fry     — постоянный урон `damage` в секунду
--   slow    — замедление: WalkSpeed = speed, пока игрок внутри

local Workspace = game:GetService("Workspace")
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Layout = require(ReplicatedStorage:WaitForChild("LabLayout"))
local lab = Workspace:WaitForChild("StalkerLab")

local folder = Instance.new("Folder")
folder.Name = "Anomalies"
folder.Parent = lab

local STYLE = {
	electra = { color = Color3.fromRGB(110, 170, 255), light = Color3.fromRGB(130, 180, 255) },
	fry = { color = Color3.fromRGB(255, 120, 40), light = Color3.fromRGB(255, 140, 60) },
	slow = { color = Color3.fromRGB(120, 200, 140), light = Color3.fromRGB(140, 220, 160) },
}

local DEFAULT_SPEED = 16
local zones = {}

local function makeVisual(a)
	local st = STYLE[a.kind]
	local part = Instance.new("Part")
	part.Name = "Anomaly_" .. a.id
	part.Anchored = true
	part.CanCollide = false
	part.CanQuery = false
	part.Shape = Enum.PartType.Ball
	part.Size = Vector3.new(a.r * 2, a.r * 2, a.r * 2)
	part.Position = Vector3.new(a.x, a.r * 0.5, a.z)
	part.Color = st.color
	part.Material = Enum.Material.ForceField
	part.Transparency = 0.7
	part.CastShadow = false
	part.Parent = folder

	local light = Instance.new("PointLight")
	light.Color = st.light
	light.Range = a.r * 2.5
	light.Brightness = 0.6
	light.Parent = part

	local pe = Instance.new("ParticleEmitter")
	pe.Color = ColorSequence.new(st.color)
	pe.LightEmission = 1
	pe.Rate = a.kind == "slow" and 14 or 28
	pe.Lifetime = NumberRange.new(0.6, 1.4)
	pe.Speed = NumberRange.new(1, a.kind == "fry" and 6 or 3)
	pe.SpreadAngle = Vector2.new(180, 180)
	pe.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.5), NumberSequenceKeypoint.new(1, 0) })
	pe.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.2), NumberSequenceKeypoint.new(1, 1) })
	pe.Parent = part

	return part, light
end

for _, a in Layout.Anomalies do
	if STYLE[a.kind] then
		local part, light = makeVisual(a)
		table.insert(zones, { cfg = a, part = part, light = light, last = os.clock() })
	end
end

local function playersInside(a)
	local list = {}
	for _, player in Players:GetPlayers() do
		local char = player.Character
		local root = char and char:FindFirstChild("HumanoidRootPart")
		local hum = char and char:FindFirstChildOfClass("Humanoid")
		if root and hum and hum.Health > 0 then
			local dx, dz = root.Position.X - a.x, root.Position.Z - a.z
			if dx * dx + dz * dz <= a.r * a.r and root.Position.Y < 10 then
				table.insert(list, hum)
			end
		end
	end
	return list
end

local slowed = {} -- [Humanoid] = true

local function flash(zone)
	local light = zone.light
	light.Brightness = 6
	zone.part.Transparency = 0.2
	task.delay(0.15, function()
		light.Brightness = 0.6
		zone.part.Transparency = 0.7
	end)
end

local acc = 0
RunService.Heartbeat:Connect(function(dt)
	acc += dt
	if acc < 0.25 then
		return
	end
	local step = acc
	acc = 0
	local now = os.clock()
	local inSlow = {}

	for _, z in zones do
		local a = z.cfg
		local inside = playersInside(a)
		if a.kind == "fry" then
			for _, hum in inside do
				hum:TakeDamage(a.damage * step)
			end
		elseif a.kind == "electra" then
			if now - z.last >= a.period then
				z.last = now
				flash(z)
				for _, hum in inside do
					hum:TakeDamage(a.damage)
				end
			end
		elseif a.kind == "slow" then
			for _, hum in inside do
				inSlow[hum] = true
				if not slowed[hum] then
					slowed[hum] = true
					hum.WalkSpeed = a.speed
				end
			end
		end
	end

	-- вышли из зоны замедления — возвращаем скорость
	for hum in slowed do
		if not inSlow[hum] then
			slowed[hum] = nil
			if hum.Parent then
				hum.WalkSpeed = DEFAULT_SPEED
			end
		end
	end
end)
