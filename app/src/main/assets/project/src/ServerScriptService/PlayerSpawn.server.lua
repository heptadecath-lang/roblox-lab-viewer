-- PlayerSpawn (Script) -> ServerScriptService/PlayerSpawn
-- Спавн игрока во входном помещении (лицом к двери D1) и зона выхода.
-- Если в Workspace уже есть свои SpawnLocation, они отключаются.

local Workspace = game:GetService("Workspace")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Layout = require(ReplicatedStorage:WaitForChild("LabLayout"))
local lab = Workspace:WaitForChild("StalkerLab")

for _, inst in Workspace:GetDescendants() do
	if inst:IsA("SpawnLocation") and inst.Name ~= "LabSpawn" then
		inst.Enabled = false
	end
end

local sp = Layout.Spawn
local spawnPos = Vector3.new(sp.x, 0.5, sp.z)
local spawn = Instance.new("SpawnLocation")
spawn.Name = "LabSpawn"
spawn.Size = Vector3.new(6, 1, 6)
spawn.Anchored = true
spawn.Neutral = true
spawn.Duration = 0
spawn.CanCollide = false
spawn.Transparency = 1
-- смотрит на восток (+X), в сторону двери D1
spawn.CFrame = CFrame.lookAt(spawnPos, spawnPos + Vector3.new(1, 0, 0))
spawn.Parent = lab

Players.RespawnTime = 3

local function toSpawn(player)
	local char = player.Character
	if char then
		char:PivotTo(spawn.CFrame + Vector3.new(0, 4, 0))
	end
end

-- Зона выхода: касание возвращает игрока на спавн
local ez = Layout.ExitZone
local zone = Instance.new("Part")
zone.Name = "ExitZone"
zone.Anchored = true
zone.CanCollide = false
zone.Transparency = 1
zone.Size = Vector3.new(ez.sx, 8, ez.sz)
zone.Position = Vector3.new(ez.x, 4, ez.z)
zone.Parent = lab

local busy = {}
zone.Touched:Connect(function(hit)
	local player = Players:GetPlayerFromCharacter(hit.Parent)
	if not player or busy[player] then
		return
	end
	busy[player] = true
	player:SetAttribute("Escapes", (player:GetAttribute("Escapes") or 0) + 1)
	toSpawn(player)
	task.delay(2, function()
		busy[player] = nil
	end)
end)

Players.PlayerRemoving:Connect(function(player)
	busy[player] = nil
end)
