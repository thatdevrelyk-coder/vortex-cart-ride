local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local UserInputService = game:GetService("UserInputService")

local ride = ReplicatedStorage:WaitForChild("CartRide")
local CartTrack = require(ride:WaitForChild("CartTrack"))
local Obstacles = require(ride:WaitForChild("Obstacles"))
local CartState = ride:WaitForChild("CartState")
local testing = ride:WaitForChild("Testing")
local cartsFolder = workspace:WaitForChild("Carts")
local player = Players.LocalPlayer

local Settings = CartTrack.Settings
local Smoothing = Settings.Smoothing
local Camera = Settings.Camera
local Controls = Settings.Controls

local function switch(name)
	local holder = testing:FindFirstChild(name)
	return holder and holder.Value == true
end
local REPORT = switch("Report") or switch("AutoRide")

local DOWN = Vector3.new(0, -workspace.Gravity, 0)

local clock = 0
local samples = {}
local clockTarget = nil
local clockOffset = nil
local interval = 1 / Settings.Ride.SendRate
local lateness = 0
local delay = math.clamp(interval * 3, Smoothing.MinDelay, Smoothing.MaxDelay)
local lastT = nil

local carts = {}
local shownAt = nil

local obstacles = {}
local function addObstacle(item)
	Obstacles.add(obstacles, item)
end
task.spawn(function()
	local folder = workspace:WaitForChild("Obstacles", 10)
	if folder then
		for _, item in ipairs(folder:GetChildren()) do
			task.spawn(addObstacle, item)
		end
		folder.ChildAdded:Connect(function(item)
			task.spawn(addObstacle, item)
		end)
	end
end)

local function cartOf(model)
	local cart = carts[model]
	if not cart then
		cart = { updates = {}, view = nil, wreckedAt = nil, drawn = false, speed = 0, base = nil }
		carts[model] = cart
	end
	return cart
end

CartState.OnClientEvent:Connect(function(t, list)
	local sample = t - clock
	table.insert(samples, { at = clock, value = sample })
	while samples[1].at < clock - Smoothing.ClockWindow do
		table.remove(samples, 1)
	end
	clockTarget = sample
	for _, s in ipairs(samples) do
		clockTarget = math.max(clockTarget, s.value)
	end
	clockOffset = clockOffset or clockTarget
	lateness += ((clockTarget - sample) - lateness) * 0.1
	if lastT and t > lastT then
		interval += ((t - lastT) - interval) * 0.1
	end
	lastT = t

	for _, e in ipairs(list) do
		local model = e[1]
		if model then
			local cart = cartOf(model)
			if e[2] == "wrecked" then
				cart.wreckedAt = cart.wreckedAt or t
			else
				local updates = cart.updates
				table.insert(updates, {
					t = t,
					mode = e[2],
					s = e[3],
					v = e[4],
					shift = e[5],
					tip = e[6],
					tipRate = e[7],
					tipSide = e[8],
					roll = e[9],
					pitch = e[10],
					spinRate = e[11],
					pos = e[12],
					vel = e[13],
				})
				while #updates > 2 and updates[1].t < t - Smoothing.Keep do
					table.remove(updates, 1)
				end
			end
		end
	end
end)

cartsFolder.ChildRemoved:Connect(function(model)
	carts[model] = nil
end)

local function viewOf(model, cart)
	if cart.view then
		return cart.view
	end
	local want = model:GetAttribute("Parts")
	if not want then
		return nil
	end
	local entries = {}
	for _, part in ipairs(model:GetChildren()) do
		local kind = part:GetAttribute("Kind")
		local offset = part:GetAttribute("Offset")
		if kind and offset then
			table.insert(entries, { part = part, kind = kind, offset = offset })
		end
	end
	if #entries < want then
		return nil
	end
	cart.view = { entries = entries, spin = 0, seg = 1, axle = model:GetAttribute("Axle") or 0 }
	return cart.view
end

local function lerp(a, b, x)
	return a + (b - a) * x
end

local function hermite(a, va, b, vb, x)
	local x2, x3 = x * x, x * x * x
	return a * (2 * x3 - 3 * x2 + 1) + va * (x3 - 2 * x2 + x) + b * (-2 * x3 + 3 * x2) + vb * (x3 - x2)
end

local function glide(a, va, b, vb, x)
	local d = b - a
	if math.abs(d) < 1e-6 then
		return lerp(a, b, x)
	end
	local alpha, beta = math.max(0, va / d), math.max(0, vb / d)
	local size = alpha * alpha + beta * beta
	if size > 9 then
		local k = 3 / math.sqrt(size)
		alpha *= k
		beta *= k
	end
	return hermite(a, alpha * d, b, beta * d, x)
end

local function flying(view, pos, vel, s)
	local track, _, seg = CartTrack.sample(s, view.seg)
	view.seg = seg
	local look = vel.Magnitude > 1 and vel.Unit or track.LookVector
	return CFrame.lookAt(pos, pos + look, track.UpVector)
end

local function onTrack(view, s)
	local frame, _, seg = CartTrack.sample(math.clamp(s, 0, CartTrack.total), view.seg)
	view.seg = seg
	return frame
end

local function carried(age)
	return Smoothing.MaxAhead * (1 - math.exp(-age / Smoothing.MaxAhead))
end

local function carryOn(view, u, age)
	if u.mode == "air" then
		return flying(view, u.pos + u.vel * age + DOWN * (0.5 * age * age), u.vel + DOWN * age, u.s)
	end
	return onTrack(view, u.s + u.v * age)
end

local function between(view, a, b, x)
	local span = b.t - a.t
	if a.mode == "rails" and b.mode == "rails" then
		return onTrack(view, glide(a.s, a.v * span, b.s, b.v * span, x))
	elseif a.mode == "air" and b.mode == "air" then
		local pos = hermite(a.pos, a.vel * span, b.pos, b.vel * span, x)
		return flying(view, pos, a.vel:Lerp(b.vel, x), lerp(a.s, b.s, x))
	end
	return carryOn(view, a, 0):Lerp(carryOn(view, b, 0), x)
end

local stats = { frames = 0, guessed = 0, held = 0, jumps = 0, rough = 0, roughest = 0, pinned = 0, since = 0 }

local function drawCarts(dt)
	clock += dt
	if not clockOffset then
		return false
	end
	local gap = clockTarget - clockOffset
	if math.abs(gap) > Smoothing.ClockJump then
		clockOffset = clockTarget
		stats.jumps += 1
	else
		clockOffset += math.clamp(gap, -Smoothing.ClockEase * dt, Smoothing.ClockEase * dt)
	end
	local wanted = math.clamp(interval * 2.5 + lateness * 2, Smoothing.MinDelay, Smoothing.MaxDelay)
	delay += (wanted - delay) * math.min(1, dt * 0.5)
	local drawAt = clock + clockOffset - delay
	shownAt = drawAt

	for model, cart in pairs(carts) do
		cart.drawn = false
		if not model.Parent then
			carts[model] = nil
			continue
		end
		if cart.wreckedAt and drawAt >= cart.wreckedAt then
			continue
		end
		local updates = cart.updates
		local count = #updates
		local view = count > 0 and viewOf(model, cart)
		if not view then
			continue
		end

		local base, s, a, b, x
		local newest = updates[count]
		if drawAt >= newest.t then
			a, b, x = newest, newest, 0
			local age = carried(drawAt - newest.t)
			if newest.mode == "rails" then
				s = newest.s + newest.v * age
			else
				base = carryOn(view, newest, age)
			end
			cart.guessed = true
		else
			if drawAt <= updates[1].t then
				a, b, x = updates[1], updates[1], 0
			else
				for i = count - 1, 1, -1 do
					if updates[i].t <= drawAt then
						a, b = updates[i], updates[i + 1]
						break
					end
				end
				x = b.t > a.t and (drawAt - a.t) / (b.t - a.t) or 0
			end
			if a.mode == "rails" and b.mode == "rails" then
				local span = b.t - a.t
				s = glide(a.s, a.v * span, b.s, b.v * span, x)
			else
				base = between(view, a, b, x)
			end
			cart.guessed = false
		end
		if s then
			local v = lerp(a.v, b.v, x)
			local last = cart.shownS
			if last and math.abs(s - last) < Smoothing.MaxHold and ((v > 0 and s < last) or (v < 0 and s > last)) then
				s = last
				stats.held += 1
			end
			base = onTrack(view, s)
		end
		cart.shownS = s

		local spinRate = lerp(a.spinRate, b.spinRate, x)
		view.spin = (view.spin - math.clamp(spinRate, -Smoothing.MaxSpin, Smoothing.MaxSpin) * dt) % (2 * math.pi)
		CartTrack.place(view.entries, base, {
			tip = math.max(0, lerp(a.tip, b.tip, x)),
			tipSide = a.tip > 0 and a.tipSide or b.tipSide,
			shift = lerp(a.shift, b.shift, x),
			roll = lerp(a.roll, b.roll, x),
			pitch = lerp(a.pitch, b.pitch, x),
			spin = view.spin,
			axle = view.axle,
		})
		cart.drawn = true
		cart.flying = a.mode == "air" or b.mode == "air"
		cart.speed = cart.flying and a.vel:Lerp(b.vel, x).Magnitude or math.abs(lerp(a.v, b.v, x))
		cart.lastBase, cart.base = cart.base, base
	end
	return true
end

local camera = workspace.CurrentCamera

local SETTLE_TIME = 0.5
local LEVEL = math.cos(math.rad(4))

local sitOffset, headOffset, offsetSeat = nil, nil, nil
local sitSeat, sitAt = nil, 0
local pinned = nil

local function pin(character, seat)
	character:PivotTo(seat.CFrame * sitOffset)
	local root = character.PrimaryPart
	if root then
		root.AssemblyAngularVelocity = Vector3.zero
	end
end
local riding = nil
local looking = false
local mouseMove = Vector2.zero
local rayParams = RaycastParams.new()
rayParams.FilterType = Enum.RaycastFilterType.Exclude
rayParams.RespectCanCollide = true

UserInputService.InputBegan:Connect(function(input, processed)
	if input.UserInputType == Controls.Look and not processed then
		looking = true
	end
end)

UserInputService.InputEnded:Connect(function(input)
	if input.UserInputType == Controls.Look then
		looking = false
	end
end)

UserInputService.InputChanged:Connect(function(input, processed)
	if input.UserInputType == Enum.UserInputType.MouseMovement then
		mouseMove += Vector2.new(input.Delta.X, input.Delta.Y)
		return
	end
	if not riding or processed or input.UserInputType ~= Enum.UserInputType.MouseWheel then
		return
	end
	local z = input.Position.Z ~= 0 and input.Position.Z or input.Delta.Z
	if z == 0 then
		return
	end
	if z > 0 then
		riding.zoom = riding.zoom < Camera.FirstPerson * 2 and Camera.MinZoom or riding.zoom / Camera.ZoomStep
	else
		riding.zoom = riding.zoom < Camera.FirstPerson and Camera.FirstPerson * 2 or riding.zoom * Camera.ZoomStep
	end
	riding.zoom = math.clamp(riding.zoom, Camera.MinZoom, Camera.MaxZoom)
end)

local function showCharacter(character, visible)
	for _, part in ipairs(character:GetDescendants()) do
		if part:IsA("Part") or part:IsA("BasePart") then
			part.LocalTransparencyModifier = visible and 0 or 1
		end
	end
end

local function stopRide(character)
	if riding then
		camera.CameraType = riding.oldType
		UserInputService.MouseBehavior = Enum.MouseBehavior.Default
		if riding.humanoid.Parent then
			riding.humanoid.AutoRotate = riding.autoRotate
		end
		if character and riding.firstPerson then
			showCharacter(character, true)
		end
		riding = nil
	end
end

local SIGHTLINES = { Vector3.zero, Vector3.new(1, 0, 0), Vector3.new(-1, 0, 0), Vector3.new(0, 1, 0), Vector3.new(0, -1, 0) }

local function roomBehind(focus, rotation, zoom)
	local back = rotation:VectorToWorldSpace(Vector3.new(0, 0, zoom))
	local nearest = 0
	for _, side in ipairs(SIGHTLINES) do
		local hit = workspace:Raycast(focus, back + rotation:VectorToWorldSpace(side), rayParams)
		if not hit then
			return zoom
		end
		nearest = math.max(nearest, (hit.Position - focus).Magnitude)
	end
	return math.max(Camera.MinZoom, math.min(zoom, nearest - 0.5))
end

local function drawRider(dt)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local seat = humanoid and humanoid.Health > 0 and humanoid.SeatPart
	local cart = seat and seat.Parent and carts[seat.Parent]
	if not cart then
		pinned = nil
		stopRide(character)
		return
	end

	if seat ~= sitSeat then
		sitSeat, sitAt = seat, os.clock()
	end
	pinned = nil
	if cart.drawn then
		local trusted = offsetSeat ~= seat or os.clock() - sitAt < SETTLE_TIME or seat.CFrame.UpVector.Y > LEVEL
		if cart.speed < 0.05 and not cart.flying and trusted then
			local head = character:FindFirstChild("Head")
			sitOffset = CFrame.new(seat.CFrame:PointToObjectSpace(character:GetPivot().Position))
			headOffset = seat.CFrame:PointToObjectSpace(head and head.Position or character:GetPivot().Position)
			offsetSeat = seat
		elseif offsetSeat == seat then
			pin(character, seat)
			pinned = { character = character, humanoid = humanoid, seat = seat }
			stats.pinned += 1
		end
	end
	local head = character:FindFirstChild("Head")
	local focus = (cart.drawn and offsetSeat == seat) and seat.CFrame:PointToWorldSpace(headOffset)
		or (head and head.Position)
		or character:GetPivot().Position

	if not riding then
		local look = camera.CFrame.LookVector
		riding = {
			yaw = math.atan2(-look.X, -look.Z),
			pitch = math.asin(math.clamp(look.Y, -1, 1)),
			zoom = math.clamp((camera.CFrame.Position - focus).Magnitude, Camera.MinZoom, Camera.MaxZoom),
			shown = nil,
			oldType = camera.CameraType,
			firstPerson = false,
			humanoid = humanoid,
			autoRotate = humanoid.AutoRotate,
		}
		camera.CameraType = Enum.CameraType.Scriptable
		humanoid.AutoRotate = false
		rayParams.FilterDescendantsInstances = { cartsFolder, character }
	end

	local firstPerson = riding.zoom < Camera.FirstPerson
	if firstPerson ~= riding.firstPerson then
		riding.firstPerson = firstPerson
		riding.shown = nil
		showCharacter(character, not firstPerson)
	end
	UserInputService.MouseBehavior = firstPerson and Enum.MouseBehavior.LockCenter
		or looking and Enum.MouseBehavior.LockCurrentPosition
		or Enum.MouseBehavior.Default
	if firstPerson or looking then
		riding.yaw -= mouseMove.X * Camera.LookSpeed
		riding.pitch = math.clamp(riding.pitch - mouseMove.Y * Camera.LookSpeed, -Camera.MaxLookAngle, Camera.MaxLookAngle)
	end
	mouseMove = Vector2.zero

	local rotation = CFrame.Angles(0, riding.yaw, 0) * CFrame.Angles(riding.pitch, 0, 0)
	local zoom = firstPerson and 0 or roomBehind(focus, rotation, riding.zoom)
	riding.shown = (riding.shown == nil or zoom < riding.shown) and zoom
		or riding.shown + (zoom - riding.shown) * math.min(1, dt * Camera.ZoomBackSpeed)
	camera.CFrame = CFrame.new(focus) * rotation * CFrame.new(0, 0, riding.shown)
end

local function measure(dt)
	stats.frames += 1
	stats.since += dt
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local seat = humanoid and humanoid.SeatPart
	local cart = seat and seat.Parent and carts[seat.Parent]
	if cart and cart.drawn and cart.lastBase then
		if cart.guessed then
			stats.guessed += 1
		end
		local moved = (cart.base.Position - cart.lastBase.Position).Magnitude
		local off = math.abs(moved - cart.speed * dt)
		stats.rough += off
		stats.roughest = math.max(stats.roughest, off)
	end
	if stats.since >= 2 then
		print(string.format(
			"[Smooth] %d fps, drawn %d ms behind the server, %d frames past the last update, %d frames waiting, %d clock jumps, cart off a steady glide by %.3f studs a frame (worst %.2f), rider pinned %d frames, camera %s",
			math.floor(stats.frames / stats.since + 0.5),
			math.floor(delay * 1000 + 0.5),
			stats.guessed,
			stats.held,
			stats.jumps,
			stats.rough / stats.frames,
			stats.roughest,
			stats.pinned,
			riding and (riding.firstPerson and "first person" or "riding") or "normal"
		))
		stats.frames, stats.guessed, stats.held, stats.jumps, stats.rough, stats.roughest, stats.pinned, stats.since = 0, 0, 0, 0, 0, 0, 0, 0
	end
end

RunService.RenderStepped:Connect(function(dt)
	if drawCarts(dt) then
		Obstacles.draw(obstacles, shownAt)
		drawRider(dt)
		if REPORT then
			measure(dt)
		end
	end
end)

RunService.Heartbeat:Connect(function()
	if pinned and pinned.humanoid.SeatPart == pinned.seat then
		pin(pinned.character, pinned.seat)
	end
end)
