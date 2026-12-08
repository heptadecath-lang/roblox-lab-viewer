-- DoorController (Script) -> ServerScriptService/DoorController
-- Двери: ProximityPrompt на панелях рядом с дверью. Дверь без кода открывается сразу,
-- с кодом — клиенту показывается кейпад (см. StarterPlayerScripts/KeypadClient).
-- Код проверяется ТОЛЬКО на сервере. Правильно введённый код навсегда разблокирует дверь.

local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")
local TweenService = game:GetService("TweenService")
local Players = game:GetService("Players")
local CollectionService = game:GetService("CollectionService")

local Layout = require(ReplicatedStorage:WaitForChild("LabLayout"))
local lab = Workspace:WaitForChild("StalkerLab")
local doorsFolder = lab:WaitForChild("Doors")

local OPEN_TIME = 0.9
local AUTO_CLOSE = 8        -- секунд до автозакрытия
local MAX_USE_DIST = 16     -- максимальная дистанция игрока до двери
local TRY_COOLDOWN = 1.0    -- пауза между попытками ввода кода

local remote = ReplicatedStorage:FindFirstChild("DoorRemote")
if not remote then
	remote = Instance.new("RemoteEvent")
	remote.Name = "DoorRemote"
	remote.Parent = ReplicatedStorage
end

local GREEN = Color3.fromRGB(40, 200, 60)
local RED = Color3.fromRGB(190, 30, 20)
local AMBER = Color3.fromRGB(190, 140, 20)

local doors = {} -- [id] = { model, panel, closedCF, openCF, code, unlocked, open, busy, token }
local lastTry = {} -- [player] = os.clock()

local function playSound(parent, soundId, volume)
	if not soundId or soundId == "" then
		return
	end
	local s = Instance.new("Sound")
	s.SoundId = soundId
	s.Volume = volume or 0.8
	s.RollOffMaxDistance = 60
	s.Parent = parent
	s:Play()
	s.Ended:Once(function()
		s:Destroy()
	end)
end

local function setScreens(id, color)
	for _, screen in CollectionService:GetTagged("DoorScreen") do
		if screen:GetAttribute("DoorId") == id then
			screen.Color = color
		end
	end
end

local function setOpen(d, open)
	if d.open == open then
		return
	end
	d.open = open
	d.token += 1
	local token = d.token
	d.model:SetAttribute("IsOpen", open)
	local goal = open and d.openCF or d.closedCF
	TweenService:Create(d.panel, TweenInfo.new(OPEN_TIME, Enum.EasingStyle.Quad), { CFrame = goal }):Play()
	playSound(d.panel, Layout.Sounds.DoorOpen, 0.9)
	setScreens(d.id, open and GREEN or (d.unlocked and AMBER or RED))
	if open then
		task.delay(AUTO_CLOSE, function()
			if d.token == token and d.open then
				setOpen(d, false)
			end
		end)
	end
end

for _, model in doorsFolder:GetChildren() do
	if model:IsA("Model") and model.PrimaryPart then
		local id = model:GetAttribute("DoorId")
		local code = model:GetAttribute("Code")
		local panel = model.PrimaryPart
		doors[id] = {
			id = id,
			model = model,
			panel = panel,
			closedCF = panel.CFrame,
			openCF = panel.CFrame + Vector3.new(0, Layout.DOOR_H, 0),
			code = (code ~= "" and code) or nil,
			unlocked = (code == "" or code == nil),
			open = false,
			token = 0,
		}
		if doors[id].unlocked then
			setScreens(id, AMBER)
		end
	end
end

local function playerNear(player, d)
	local char = player.Character
	local root = char and char:FindFirstChild("HumanoidRootPart")
	return root ~= nil and (root.Position - d.panel.Position).Magnitude <= MAX_USE_DIST
end

-- Нажатие на ProximityPrompt
for _, desc in doorsFolder:GetDescendants() do
	if desc:IsA("ProximityPrompt") then
		desc.Triggered:Connect(function(player)
			local d = doors[desc:GetAttribute("DoorId")]
			if not d or not playerNear(player, d) then
				return
			end
			if d.unlocked then
				setOpen(d, not d.open)
			else
				playSound(d.panel, Layout.Sounds.DoorDenied, 0.5)
				remote:FireClient(player, "OpenKeypad", d.id, d.model:GetAttribute("Label"))
			end
		end)
	end
end

-- Ввод кода с клиента
remote.OnServerEvent:Connect(function(player, action, doorId, code)
	if action ~= "SubmitCode" or typeof(doorId) ~= "string" or typeof(code) ~= "string" then
		return
	end
	if #code > 8 then
		return
	end
	local d = doors[doorId]
	if not d or not playerNear(player, d) then
		return
	end

	local now = os.clock()
	if lastTry[player] and now - lastTry[player] < TRY_COOLDOWN then
		return
	end
	lastTry[player] = now

	if d.unlocked or code == d.code then
		d.unlocked = true
		playSound(d.panel, Layout.Sounds.CodeOk, 0.7)
		remote:FireClient(player, "CodeResult", d.id, true)
		setOpen(d, true)
	else
		playSound(d.panel, Layout.Sounds.DoorDenied, 0.7)
		remote:FireClient(player, "CodeResult", d.id, false)
	end
end)

Players.PlayerRemoving:Connect(function(player)
	lastTry[player] = nil
end)
