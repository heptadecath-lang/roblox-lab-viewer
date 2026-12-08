-- LampFlicker (Script) -> ServerScriptService/LampFlicker
-- Мигание ламп. Состояние каждой лампы задаёт BuildLab (атрибут State):
--   steady  — горит ровно
--   flicker — мигает, иногда надолго гаснет
--   dead    — не горит

local CollectionService = game:GetService("CollectionService")
local Workspace = game:GetService("Workspace")

Workspace:WaitForChild("StalkerLab")

local ON_COLOR = Color3.fromRGB(255, 236, 190)
local OFF_COLOR = Color3.fromRGB(40, 40, 38)

local function setLamp(model, on, level)
	local bulb = model:FindFirstChild("Bulb")
	if not bulb then
		return
	end
	local light = bulb:FindFirstChildOfClass("PointLight")
	level = level or 1
	if light then
		light.Enabled = on
		light.Brightness = (model:GetAttribute("BaseBrightness") or 1.4) * level
	end
	if on then
		bulb.Material = Enum.Material.Neon
		bulb.Color = ON_COLOR:Lerp(OFF_COLOR, 1 - level)
	else
		bulb.Material = Enum.Material.SmoothPlastic
		bulb.Color = OFF_COLOR
	end
end

local function runFlicker(model)
	local rng = Random.new(#model.Name * 7919 + math.floor(os.clock() * 1000))
	task.spawn(function()
		while model.Parent do
			task.wait(rng:NextNumber(1.5, 7)) -- стабильный период
			for _ = 1, rng:NextInteger(2, 7) do -- серия быстрых морганий
				setLamp(model, false)
				task.wait(rng:NextNumber(0.03, 0.12))
				setLamp(model, true, rng:NextNumber(0.4, 1))
				task.wait(rng:NextNumber(0.03, 0.15))
			end
			if rng:NextNumber() < 0.2 then -- иногда гаснет надолго
				setLamp(model, false)
				task.wait(rng:NextNumber(1.5, 5))
			end
			setLamp(model, true)
		end
	end)
end

local function init(model)
	local state = model:GetAttribute("State")
	if state == "dead" then
		setLamp(model, false)
	elseif state == "flicker" then
		setLamp(model, true)
		runFlicker(model)
	else
		setLamp(model, true)
	end
end

for _, lamp in CollectionService:GetTagged("LabLamp") do
	init(lamp)
end
CollectionService:GetInstanceAddedSignal("LabLamp"):Connect(init)
