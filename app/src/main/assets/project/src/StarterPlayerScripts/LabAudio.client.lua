-- LabAudio (LocalScript) -> StarterPlayer/StarterPlayerScripts/LabAudio
-- Звук: гулкие шаги по бетону, гул вентиляции (зацикленный) и редкие капли.
-- ID звуков берутся из ReplicatedStorage/LabLayout (Layout.Sounds).
-- Пустая строка в Hum / Drip = этот звук отключён (нужен свой аудио-ассет, см. README).

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")

local Layout = require(ReplicatedStorage:WaitForChild("LabLayout"))
local S = Layout.Sounds
local player = Players.LocalPlayer
local rng = Random.new()

SoundService.AmbientReverb = Enum.ReverbType.StoneCorridor

local function newSound(id, volume, looped)
	local s = Instance.new("Sound")
	s.SoundId = id
	s.Volume = volume
	s.Looped = looped or false
	s.Parent = SoundService
	return s
end

-- Гул
if S.Hum and S.Hum ~= "" then
	newSound(S.Hum, 0.35, true):Play()
end

-- Капли: случайные, с разной высотой тона
if S.Drip and S.Drip ~= "" then
	task.spawn(function()
		local drip = newSound(S.Drip, 0.4, false)
		while true do
			task.wait(rng:NextNumber(3, 11))
			drip.PlaybackSpeed = rng:NextNumber(0.85, 1.2)
			drip:Play()
		end
	end)
end

-- Шаги
local function setupCharacter(char)
	local hum = char:WaitForChild("Humanoid")
	local root = char:WaitForChild("HumanoidRootPart")

	-- глушим стандартные шаги, чтобы не было двойного звука
	local default = root:WaitForChild("Running", 5)
	if default then
		default.Volume = 0
	end

	local step = Instance.new("Sound")
	step.Name = "LabFootstep"
	step.SoundId = S.Footstep
	step.Volume = 0.55
	step.RollOffMaxDistance = 70
	step.Parent = root

	local alive = true
	hum.Died:Connect(function()
		alive = false
	end)

	task.spawn(function()
		while alive and char.Parent do
			local speed = root.AssemblyLinearVelocity * Vector3.new(1, 0, 1)
			local moving = speed.Magnitude > 1 and hum.FloorMaterial ~= Enum.Material.Air
			if moving then
				step.PlaybackSpeed = rng:NextNumber(0.75, 0.95) -- ниже тон = «тяжелее» и гулче
				step:Play()
				task.wait(math.clamp(7.5 / math.max(speed.Magnitude, 1), 0.28, 0.7))
			else
				task.wait(0.1)
			end
		end
	end)
end

if player.Character then
	task.spawn(setupCharacter, player.Character)
end
player.CharacterAdded:Connect(setupCharacter)
