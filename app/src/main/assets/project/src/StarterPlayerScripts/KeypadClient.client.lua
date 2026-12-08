-- KeypadClient (LocalScript) -> StarterPlayer/StarterPlayerScripts/KeypadClient
-- Экран ввода кода для дверей. Открывается по сигналу сервера (DoorController).

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local player = Players.LocalPlayer
local remote = ReplicatedStorage:WaitForChild("DoorRemote")

local gui = Instance.new("ScreenGui")
gui.Name = "KeypadGui"
gui.ResetOnSpawn = false
gui.Enabled = false
gui.IgnoreGuiInset = true
gui.Parent = player:WaitForChild("PlayerGui")

local frame = Instance.new("Frame")
frame.AnchorPoint = Vector2.new(0.5, 0.5)
frame.Position = UDim2.fromScale(0.5, 0.5)
frame.Size = UDim2.fromOffset(240, 340)
frame.BackgroundColor3 = Color3.fromRGB(26, 28, 28)
frame.BorderSizePixel = 2
frame.BorderColor3 = Color3.fromRGB(90, 90, 80)
frame.Parent = gui

local title = Instance.new("TextLabel")
title.Size = UDim2.new(1, -40, 0, 28)
title.Position = UDim2.fromOffset(10, 6)
title.BackgroundTransparency = 1
title.TextColor3 = Color3.fromRGB(190, 190, 170)
title.Font = Enum.Font.Code
title.TextSize = 16
title.TextXAlignment = Enum.TextXAlignment.Left
title.Text = "ЗАМОК"
title.Parent = frame

local closeBtn = Instance.new("TextButton")
closeBtn.Size = UDim2.fromOffset(24, 24)
closeBtn.Position = UDim2.new(1, -30, 0, 8)
closeBtn.BackgroundColor3 = Color3.fromRGB(60, 30, 28)
closeBtn.TextColor3 = Color3.fromRGB(220, 180, 170)
closeBtn.Font = Enum.Font.Code
closeBtn.TextSize = 16
closeBtn.Text = "X"
closeBtn.Parent = frame

local display = Instance.new("TextLabel")
display.Size = UDim2.new(1, -20, 0, 48)
display.Position = UDim2.fromOffset(10, 40)
display.BackgroundColor3 = Color3.fromRGB(8, 20, 10)
display.TextColor3 = Color3.fromRGB(70, 230, 90)
display.Font = Enum.Font.Code
display.TextSize = 30
display.Text = ""
display.Parent = frame

local currentDoor = nil
local entered = ""
local MAX_LEN = 4

local function refresh()
	display.Text = entered .. string.rep("_", MAX_LEN - #entered)
end

local function flash(color, text)
	display.TextColor3 = color
	display.Text = text
	task.delay(0.9, function()
		display.TextColor3 = Color3.fromRGB(70, 230, 90)
		refresh()
	end)
end

local function closeKeypad()
	gui.Enabled = false
	currentDoor = nil
	entered = ""
end

local function submit()
	if currentDoor and #entered > 0 then
		remote:FireServer("SubmitCode", currentDoor, entered)
		entered = ""
	end
end

local keys = { "1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "OK" }
for i, key in ipairs(keys) do
	local col = (i - 1) % 3
	local row = math.floor((i - 1) / 3)
	local b = Instance.new("TextButton")
	b.Size = UDim2.fromOffset(64, 48)
	b.Position = UDim2.fromOffset(14 + col * 74, 104 + row * 56)
	b.BackgroundColor3 = Color3.fromRGB(48, 50, 48)
	b.TextColor3 = Color3.fromRGB(215, 215, 200)
	b.Font = Enum.Font.Code
	b.TextSize = 22
	b.Text = key
	b.Parent = frame
	b.Activated:Connect(function()
		if key == "C" then
			entered = ""
			refresh()
		elseif key == "OK" then
			submit()
		elseif #entered < MAX_LEN then
			entered ..= key
			refresh()
		end
	end)
end

closeBtn.Activated:Connect(closeKeypad)

remote.OnClientEvent:Connect(function(action, doorId, arg)
	if action == "OpenKeypad" then
		currentDoor = doorId
		entered = ""
		title.Text = "ЗАМОК: " .. tostring(arg or doorId)
		refresh()
		gui.Enabled = true
	elseif action == "CodeResult" and doorId == currentDoor then
		if arg then
			flash(Color3.fromRGB(70, 230, 90), "ОТКРЫТО")
			task.delay(0.8, closeKeypad)
		else
			flash(Color3.fromRGB(230, 60, 40), "ОШИБКА")
		end
	end
end)
