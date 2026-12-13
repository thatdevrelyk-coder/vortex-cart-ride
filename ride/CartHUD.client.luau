local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local UserInputService = game:GetService("UserInputService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ride = ReplicatedStorage:WaitForChild("CartRide")
local CartTrack = require(ride:WaitForChild("CartTrack"))
local CartControl = ride:WaitForChild("CartControl")
local RideMessage = ride:WaitForChild("RideMessage")
local cartsFolder = workspace:WaitForChild("Carts")
local player = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui")

local Settings = CartTrack.Settings
local Hud = Settings.Hud
local Controls = Settings.Controls

local STATES = {
	air = Hud.Airtime,
	twowheels = Hud.TwoWheels,
	spin = Hud.Wheelspin,
	skid = Hud.Skidding,
}

local BUTTONS = { Go = "go", Back = "back", NewCart = "respawn", HopOut = "exit" }

local function keySet(list)
	local set = {}
	for _, key in ipairs(list) do
		set[key] = true
	end
	return set
end
local FORWARD = keySet(Controls.Forward)
local BACK = keySet(Controls.Back)
local NEW_CART = keySet(Controls.NewCart)
local HOP_OUT = keySet(Controls.HopOut)

local designed = {}

local function element(name)
	local gui = playerGui:FindFirstChild(Hud.Gui)
	return gui and gui:FindFirstChild(name, true)
end

local function setText(item, text, color)
	if item then
		pcall(function()
			if designed[item] == nil then
				designed[item] = item.TextColor3
			end
			item.Text = text
			item.TextColor3 = color or designed[item]
		end)
	end
end

local function setVisible(item, visible)
	if item then
		pcall(function()
			item.Visible = visible
		end)
	end
end

local toastToken = 0
RideMessage.OnClientEvent:Connect(function(message)
	toastToken += 1
	local mine = toastToken
	setText(element("Toast"), message)
	setVisible(element("Toast"), true)
	task.delay(Settings.Messages.ShowFor, function()
		if toastToken == mine then
			setVisible(element("Toast"), false)
		end
	end)
end)

local keys = { go = false, back = false }
local buttons = { go = false, back = false }
local sent = 0
local riding = nil

local function sendThrottle()
	local t = 0
	if riding then
		if keys.go or buttons.go then
			t += 1
		end
		if keys.back or buttons.back then
			t -= 1
		end
	end
	if t ~= sent then
		sent = t
		CartControl:FireServer(t)
	end
end

UserInputService.InputBegan:Connect(function(input, processed)
	if processed then
		return
	end
	local key = input.KeyCode
	if FORWARD[key] then
		keys.go = true
	elseif BACK[key] then
		keys.back = true
	elseif NEW_CART[key] then
		CartControl:FireServer("respawn")
	elseif HOP_OUT[key] and riding then
		CartControl:FireServer("exit")
	end
	sendThrottle()
end)

UserInputService.InputEnded:Connect(function(input)
	if FORWARD[input.KeyCode] then
		keys.go = false
	elseif BACK[input.KeyCode] then
		keys.back = false
	end
	sendThrottle()
end)

local function wire(button, action)
	pcall(function()
		if action == "go" or action == "back" then
			button.MouseButton1Down:Connect(function()
				buttons[action] = true
				sendThrottle()
			end)
			button.MouseButton1Up:Connect(function()
				buttons[action] = false
				sendThrottle()
			end)
		else
			button.MouseButton1Click:Connect(function()
				CartControl:FireServer(action)
			end)
		end
	end)
end

local wiredGui = nil

local function wireGui(gui)
	wiredGui = gui
	designed = {}
	buttons.go, buttons.back = false, false
	if gui then
		for _, item in ipairs(gui:GetDescendants()) do
			local action = BUTTONS[item.Name]
			if action and (item:IsA("TextButton") or item:IsA("ImageButton")) then
				wire(item, action)
			end
		end
	end
end

local function watch(character)
	local humanoid = character:WaitForChild("Humanoid")
	humanoid.Seated:Connect(function(active, seat)
		local cart = active and seat and seat.Parent
		if cart and cart.Parent == cartsFolder then
			riding = cart
		else
			riding = nil
			buttons.go, buttons.back = false, false
		end
		sendThrottle()
	end)
end

if player.Character then
	watch(player.Character)
end
player.CharacterAdded:Connect(watch)

RunService.RenderStepped:Connect(function()
	local gui = playerGui:FindFirstChild(Hud.Gui)
	if gui ~= wiredGui then
		wireGui(gui)
	end
	if not gui then
		return
	end
	setVisible(element("Panel"), riding ~= nil)
	setVisible(element("Hint"), riding ~= nil)
	if riding then
		setText(element("Speed"), tostring(riding:GetAttribute("Speed") or 0))
		local g = riding:GetAttribute("G") or 1
		setText(element("GForce"), string.format("%.1f g", g), (g > Hud.HighG or g < Hud.LowG) and Hud.WarningColor or nil)
		local flung, wrecked = riding:GetAttribute("Flung"), riding:GetAttribute("Wrecked")
		setText(element("State"), (flung or wrecked) and "" or (STATES[riding:GetAttribute("State") or ""] or ""))
		local t = riding:GetAttribute("RideTime") or 0
		setText(element("Time"), string.format("%d:%04.1f", math.floor(t / 60), t % 60))
	end
end)
