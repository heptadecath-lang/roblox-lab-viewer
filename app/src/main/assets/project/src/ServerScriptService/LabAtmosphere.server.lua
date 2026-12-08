-- LabAtmosphere (Script) -> ServerScriptService/LabAtmosphere
-- Тёмное освещение, туман и постэффекты. Значения берутся из LabLayout.Lighting.
-- Скрипт сам выставляет Lighting при запуске игры, ручная настройка не обязательна
-- (но все значения продублированы в README).

local Lighting = game:GetService("Lighting")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local Layout = require(ReplicatedStorage:WaitForChild("LabLayout"))
local L = Layout.Lighting

Lighting.Ambient = L.Ambient
Lighting.OutdoorAmbient = L.OutdoorAmbient
Lighting.Brightness = L.Brightness
Lighting.ClockTime = L.ClockTime
Lighting.EnvironmentDiffuseScale = L.EnvironmentDiffuseScale
Lighting.EnvironmentSpecularScale = L.EnvironmentSpecularScale
Lighting.GlobalShadows = true
Lighting.ShadowSoftness = 0.3
Lighting.ExposureCompensation = 0
Lighting.FogColor = L.FogColor
Lighting.FogStart = L.FogStart
Lighting.FogEnd = L.FogEnd

-- Убираем небо: под землёй его быть не должно
for _, child in Lighting:GetChildren() do
	if child:IsA("Sky") or child:IsA("Atmosphere") then
		child:Destroy()
	end
end

local function ensure(className, name)
	local obj = Lighting:FindFirstChild(name)
	if obj and not obj:IsA(className) then
		obj:Destroy()
		obj = nil
	end
	if not obj then
		obj = Instance.new(className)
		obj.Name = name
		obj.Parent = Lighting
	end
	return obj
end

local cc = ensure("ColorCorrectionEffect", "LabColor")
cc.Brightness = -0.04
cc.Contrast = 0.15
cc.Saturation = -0.35
cc.TintColor = Color3.fromRGB(215, 235, 220) -- холодный зеленоватый оттенок

local bloom = ensure("BloomEffect", "LabBloom")
bloom.Intensity = 0.35
bloom.Size = 20
bloom.Threshold = 1.1

local blur = ensure("BlurEffect", "LabBlur")
blur.Size = 0 -- на случай ручных эффектов, например вспышек аномалии
