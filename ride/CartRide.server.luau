local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ride = ReplicatedStorage:WaitForChild("CartRide")
local CartTrack = require(ride:WaitForChild("CartTrack"))
local Obstacles = require(ride:WaitForChild("Obstacles"))
local CartControl = ride:WaitForChild("CartControl")
local RideMessage = ride:WaitForChild("RideMessage")
local CartState = ride:WaitForChild("CartState")
local testing = ride:WaitForChild("Testing")
local station = workspace:WaitForChild("Station")
local rideButton = station:WaitForChild("RideButton")

local Settings = CartTrack.Settings
local Driving = Settings.Driving
local Tipping = Settings.Tipping
local Air = Settings.Air
local Crashes = Settings.Crashes
local Flings = Settings.Flings
local Springs = Settings.Springs
local Ride = Settings.Ride
local Prompt = Settings.Prompt
local Leaderboard = Settings.Leaderboard
local Messages = Settings.Messages
local Hud = Settings.Hud
local Auto = Settings.AutoRide

local trackPoints = workspace:FindFirstChild("TrackPoints")
if trackPoints then
	trackPoints:Destroy()
end

local template = station:FindFirstChild("Cart")
if not (template and template:IsA("Model") and template:FindFirstChild("Base")) then
	error("CartRide: Workspace.Station needs the Cart model (with its Base part). Every rider gets a copy of it.")
end
template.Parent = nil

local obstacles = Obstacles.find()

local function switch(name)
	local holder = testing:FindFirstChild(name)
	return holder and holder.Value
end
local AUTO_RIDE = switch("AutoRide") == true
local REPORT = AUTO_RIDE or switch("Report") == true
local AUTO_RAM = AUTO_RIDE and switch("Ram") == true
local startAt = AUTO_RIDE and switch("StartAt")
local SPAWN_AT = (type(startAt) == "number" and startAt > 0) and startAt or Ride.SpawnDistance

local GRAVITY = workspace.Gravity
local DOWN = Vector3.new(0, -GRAVITY, 0)
local HALF_GAUGE = CartTrack.HALF_GAUGE
local CENTRE_HEIGHT = Tipping.CentreHeight
local TIPPING_POINT = CartTrack.TIPPING_POINT
local TIP_INERTIA = HALF_GAUGE ^ 2 + CENTRE_HEIGHT ^ 2 + Tipping.WeightSpread
local MAX_STEP = 1 / Ride.PhysicsRate

local elapsed = 0

local points, dist, count, total = CartTrack.points, CartTrack.dist, CartTrack.count, CartTrack.total
local sample, project = CartTrack.sample, CartTrack.project

local finishS = total
do
	local best = math.huge
	for i = 1, count do
		local d = (points[i] - CartTrack.finish).Magnitude
		if d < best then
			best, finishS = d, dist[i]
		end
	end
end

local KINDS = { Frame = "gear", Body = "body", Wheels = "wheel" }
local ROOT_RANK = { gear = 2, body = 1, wheel = 0 }

local function isPart(x)
	return x:IsA("Part") or x:IsA("BasePart")
end

local function kindOf(part, model)
	local node = part.Parent
	while node and node ~= model do
		local kind = KINDS[node.Name]
		if kind then
			return kind
		end
		node = node.Parent
	end
	return part.Name == "Base" and "gear" or "body"
end

local AXLE = CartTrack.RAIL_TOP
do
	local base = template:FindFirstChild("Base")
	for _, d in ipairs(template:GetDescendants()) do
		if isPart(d) and kindOf(d, template) == "wheel" then
			AXLE = base.CFrame:ToObjectSpace(d.CFrame).Y
			break
		end
	end
end
local WHEEL_RADIUS = math.max(AXLE - CartTrack.RAIL_TOP, 0.05)
local HIT_BOX = CFrame.new(0, AXLE + Flings.HitBoxAboveAxle, 0)

local cartsFolder = Instance.new("Folder")
cartsFolder.Name = "Carts"
cartsFolder.Parent = workspace

local carts = {}

local function buildCart(owner)
	local model = template:Clone()
	model.Name = owner.Name .. "'s cart"
	local base = model:FindFirstChild("Base")
	local parts, seat, root, rootRank, rootSize = {}, nil, base, -1, -1
	for _, d in ipairs(model:GetDescendants()) do
		if isPart(d) then
			local entry = {
				part = d,
				kind = d == base and "gear" or kindOf(d, model),
				offset = base.CFrame:ToObjectSpace(d.CFrame),
				solid = d.CanCollide,
			}
			table.insert(parts, entry)
			if not seat and d:IsA("Seat") then
				seat = d
			end
			local size = d.Size.X * d.Size.Y * d.Size.Z
			local rank = ROOT_RANK[entry.kind]
			if entry.solid and (rank > rootRank or (rank == rootRank and size > rootSize)) then
				root, rootRank, rootSize = d, rank, size
			end
		end
	end
	for _, entry in ipairs(parts) do
		local p = entry.part
		p.Anchored = true
		p.CanCollide = false
		p.Parent = model
		p:SetAttribute("Kind", entry.kind)
		p:SetAttribute("Offset", entry.offset)
	end
	for _, child in ipairs(model:GetChildren()) do
		if KINDS[child.Name] and not isPart(child) then
			child:Destroy()
		end
	end
	if not seat then
		error("CartRide: the Cart model needs a Seat for the rider")
	end
	model:SetAttribute("Parts", #parts)
	model:SetAttribute("Axle", AXLE)
	return model, parts, seat, root
end

local function place(state, base)
	CartTrack.place(state.parts, base, state)
end

local function currentBase(state)
	if state.mode == "air" then
		local look = state.vel.Magnitude > 1 and state.vel.Unit or state.trackFrame.LookVector
		return CFrame.lookAt(state.pos, state.pos + look, state.trackFrame.UpVector)
	end
	return (sample(state.s, state.seg))
end

local function formatTime(seconds)
	return string.format("%d:%04.1f", math.floor(seconds / 60), seconds % 60)
end

local function removeCart(model)
	carts[model] = nil
	model:Destroy()
end

local function riderOf(state)
	local humanoid = state.seat.Occupant
	local character = humanoid and humanoid.Parent
	return humanoid, character, character and Players:GetPlayerFromCharacter(character)
end

local function addStats(player)
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	stats.Parent = player
	for _, column in ipairs({ { "IntValue", Leaderboard.Rides }, { "StringValue", Leaderboard.Best }, { "IntValue", Leaderboard.Crashes } }) do
		local value = Instance.new(column[1])
		value.Name = column[2]
		value.Parent = stats
	end
	stats[Leaderboard.Best].Value = Leaderboard.NoBest
	player:SetAttribute("BestSeconds", 0)
end
Players.PlayerAdded:Connect(addStats)
for _, player in ipairs(Players:GetPlayers()) do
	addStats(player)
end

local function addStat(player, name)
	local stats = player and player:FindFirstChild("leaderstats")
	local value = stats and stats:FindFirstChild(name)
	if value then
		value.Value += 1
	end
end

local function tell(player, message)
	if player then
		RideMessage:FireClient(player, message)
	end
end

local function report(state, note)
	local humanoid = riderOf(state)
	local doing = state.mode == "air" and "in the air"
		or state.mode == "wrecked" and (state.flung and "tumbling" or "crashed")
		or state.tip > Hud.TwoWheelsAt and "on two wheels"
		or state.slip == "skid" and "skidding"
		or state.slip == "spin" and "wheelspin"
		or "rolling"
	print(string.format(
		"[AutoRide] %s: %s%d/%d studs, %d studs/s, throttle %d, %s, %.1fg down, %.1fg sideways, tipped %d degrees, seated %s",
		state.owner.Name,
		note and (note .. " - ") or "",
		math.floor(state.s),
		math.floor(total),
		math.floor(state.v + 0.5),
		state.throttle,
		doing,
		state.load / GRAVITY,
		state.side / GRAVITY,
		math.floor(math.deg(state.tip) + 0.5),
		humanoid and "yes" or "no"
	))
end

local function finish(state)
	state.finished = true
	state.finishedAt = elapsed
	local _, _, player = riderOf(state)
	if not player then
		return
	end
	local seconds = elapsed - state.started
	addStat(player, Leaderboard.Rides)
	local best = player:GetAttribute("BestSeconds") or 0
	if best == 0 or seconds < best then
		player:SetAttribute("BestSeconds", seconds)
		player.leaderstats[Leaderboard.Best].Value = formatTime(seconds)
	end
	tell(player, CartTrack.fill(Messages.Finished, { time = formatTime(seconds) }))
	if REPORT then
		report(state, "FINISHED in " .. formatTime(seconds))
	end
end

local function loosen(state, velocity, spin)
	place(state, currentBase(state))
	state.mode = "wrecked"
	state.wreckedAt = elapsed
	local root = state.root
	for _, entry in ipairs(state.parts) do
		if entry.part ~= root then
			local weld = Instance.new("WeldConstraint")
			weld.Part0 = root
			weld.Part1 = entry.part
			weld.Parent = root
		end
		entry.part.CanCollide = entry.solid
	end
	for _, entry in ipairs(state.parts) do
		entry.part.Anchored = false
	end
	pcall(function()
		root:SetNetworkOwner(nil)
	end)
	local jank = Vector3.new(math.random() - 0.5, math.random() - 0.5, math.random() - 0.5) * 4
	pcall(function()
		root.AssemblyLinearVelocity = velocity
		root.AssemblyAngularVelocity = (spin or Vector3.zero) + jank
	end)
end

local function crash(state, why, velocity, spin)
	if state.mode == "wrecked" then
		return
	end
	loosen(state, velocity, spin)
	state.model:SetAttribute("Wrecked", true)
	local _, _, player = riderOf(state)
	addStat(player or state.owner, Leaderboard.Crashes)
	tell(player, why and why .. " " .. Messages.NewCart or Messages.NewCart)
	if REPORT then
		report(state, "WRECKED: " .. (why or "hit the end of the track"))
	end
end

local function tumble(state, velocity, spin)
	if state.mode == "wrecked" then
		return
	end
	loosen(state, velocity, spin)
	state.model:SetAttribute("Flung", true)
	local _, _, player = riderOf(state)
	tell(player, CartTrack.fill(Messages.Flung, { obstacle = state.flung }) .. " " .. Messages.NewCart)
	if REPORT then
		report(state, "TUMBLING: the " .. state.flung .. " flung it off the track")
	end
end

local function landBadly(state, why, velocity, spin)
	if state.flung then
		tumble(state, velocity, spin)
	else
		crash(state, why, velocity, spin)
	end
end

local function tipSpin(state, frame)
	return frame.ZVector * (state.tipSide < 0 and state.tipRate or -state.tipRate)
end

local function stepRails(state, dt, driving)
	local frame, bend, seg = sample(state.s, state.seg)
	state.seg = seg
	local tangent, up = frame.LookVector, frame.UpVector
	local v = state.v

	local push = bend * (v * v) - DOWN
	local load = push:Dot(up)
	local side = push:Dot(frame.RightVector)
	state.load, state.side = load, side

	if load < -Air.LiftOff then
		state.mode = "air"
		state.pos = frame.Position
		state.vel = tangent * v
		state.airTime = 0
		state.trackFrame = frame
		return
	end

	local pressed = math.max(load, 0)
	local share = state.tip > Tipping.TwoWheelsAt and 0.5 or 1
	local grip = Driving.Grip * pressed * share
	local sliding = Driving.SkidGrip * pressed * share

	local drive, brake = 0, 0
	state.slip = nil
	local throttle = driving and state.throttle or 0
	if throttle ~= 0 then
		if v * throttle < -1 then
			if Driving.Brakes <= grip then
				brake = Driving.Brakes
			else
				brake = sliding
				state.slip = "skid"
			end
		elseif throttle > 0 then
			drive = Driving.Power * math.clamp((Driving.TopSpeed - v) / 8, 0, 1)
		else
			drive = -Driving.ReversePower * math.clamp((Driving.ReverseTopSpeed + v) / 4, 0, 1)
		end
		if math.abs(drive) > grip then
			drive = math.sign(drive) * grip
			state.slip = "spin"
		end
	end

	v += (-GRAVITY * tangent.Y + drive) * dt
	local slowing = (Driving.RollingResistance * pressed + Driving.AirDrag * v * v + brake) * dt
	if math.abs(v) <= slowing then
		v = 0
	else
		v -= math.sign(v) * slowing
	end
	state.accel = (v - state.v) / dt
	state.v = v
	state.s += v * dt

	if state.slip == "skid" then
		state.spinRate = 0
	elseif state.slip == "spin" then
		state.spinRate = (v + math.sign(drive) * 25) / WHEEL_RADIUS
	else
		state.spinRate = v / WHEEL_RADIUS
	end
	state.spin = (state.spin - state.spinRate * dt) % (2 * math.pi)

	if state.tip <= 0 then
		state.tipSide = side >= 0 and -1 or 1
	end
	local outward = -side * state.tipSide
	local a = state.tip
	local torque = outward * (HALF_GAUGE * math.sin(a) + CENTRE_HEIGHT * math.cos(a))
		- pressed * (HALF_GAUGE * math.cos(a) - CENTRE_HEIGHT * math.sin(a))
	state.tipRate += (torque / TIP_INERTIA - Tipping.Damping * state.tipRate) * dt
	state.tip += state.tipRate * dt
	if state.tip <= 0 then
		if state.tipRate < -2 then
			state.jolt += -state.tipRate * 0.15
		end
		state.tip, state.tipRate = 0, 0
	elseif state.tip > TIPPING_POINT then
		crash(state, Messages.TippedOver, tangent * v + up * 6, tipSpin(state, frame))
		return
	end

	if state.s < 0 or state.s > total then
		state.s = math.clamp(state.s, 0, total)
		if math.abs(v) > Crashes.BufferSmash then
			crash(state, nil, tangent * v + up * (math.abs(v) * 0.35), frame.RightVector * (v * 0.15))
			return
		end
		state.jolt += math.abs(v) / 30
		state.v = -v * Crashes.BufferBounce
	end
end

local function stepAir(state, dt)
	state.vel += (DOWN - state.vel * (Driving.AirDrag * state.vel.Magnitude)) * dt
	state.pos += state.vel * dt
	state.airTime += dt
	state.spin = (state.spin - state.spinRate * dt) % (2 * math.pi)
	state.tip = math.max(0, state.tip + state.tipRate * dt)
	state.load, state.side, state.slip = 0, 0, nil

	state.s = project(state.pos, state.seg)
	local frame, _, seg = sample(state.s, state.seg)
	state.seg = seg
	state.trackFrame = frame
	state.v = state.vel:Dot(frame.LookVector)
	local rel = frame:PointToObjectSpace(state.pos)
	if rel.Y > 0 then
		return
	end

	local up = frame.UpVector
	local impact = -state.vel:Dot(up)
	if math.abs(rel.Z) > 1 then
		landBadly(state, Messages.OffTheEnd, state.vel)
	elseif math.abs(rel.X) > Air.MissedRails then
		landBadly(state, Messages.MissedRails, state.vel, frame.LookVector * (rel.X > 0 and -3 or 3))
	elseif state.tip > TIPPING_POINT then
		landBadly(state, Messages.LandedOnSide, state.vel, tipSpin(state, frame))
	elseif impact > Air.HardLanding and not state.flung then
		landBadly(state, Messages.AxleSnapped, state.vel + up * (impact * 0.4))
	elseif impact > Air.BumpyLanding then
		state.pos = frame * Vector3.new(rel.X, 0, 0)
		state.vel += up * (impact * (1 + Air.LandingBounce))
		state.jolt += impact / 40
	else
		state.mode = "rails"
		state.flung = nil
		state.v = state.vel:Dot(frame.LookVector)
		state.shift = rel.X
		state.jolt += impact / 40
	end
end

local function hitObstacles(state)
	if #obstacles == 0 then
		return
	end
	local base = currentBase(state)
	local box = base * HIT_BOX
	local hit, at = Obstacles.touching(obstacles, elapsed, box, Flings.HitBox)
	if not hit or (hit == state.flungBy and elapsed - state.flungAt < Flings.Grace) then
		return
	end
	local name = hit.instance.Name
	local ours = state.mode == "air" and state.vel or base.LookVector * state.v
	local theirs = Obstacles.velocity(hit, elapsed, at)

	local level = Vector3.new(1, 0, 1)
	local away = (box.Position - at) * level
	if away.Magnitude < 0.05 then
		away = theirs * level
	end
	if away.Magnitude < 0.05 then
		away = -base.LookVector * level
	end
	away = away.Unit
	local met = math.max(0, (theirs - ours):Dot(away))
	local push = math.max(Flings.MinSpeed, met * Flings.Bounce)

	if state.mode ~= "air" then
		state.mode = "air"
		state.airTime = 0
		state.trackFrame = base
	end
	state.pos = base.Position
	state.vel = ours + away * push + Vector3.yAxis * (Flings.Lift * GRAVITY + push / 2)
	local sideways = away:Dot(base.RightVector)
	state.tipSide = sideways >= 0 and -1 or 1
	state.tipRate += Flings.Roll * math.abs(sideways) * (0.5 + math.random() * 0.5)
	state.jolt += push / 20
	state.flung = name
	state.flungBy, state.flungAt = hit, elapsed
	if REPORT then
		report(state, string.format("flung by the %s at %d studs/s", name, math.floor(push + 0.5)))
	end
end

local function sway(state, dt)
	local rollTarget = math.clamp(Springs.Lean * state.side / GRAVITY, -Springs.MaxLean, Springs.MaxLean)
	local pitchTarget = math.clamp(Springs.Pitch * state.accel, -Springs.MaxPitch, Springs.MaxPitch)
	state.rollRate += (Springs.Stiffness * (rollTarget - state.roll) - Springs.Damping * state.rollRate) * dt
	state.roll += state.rollRate * dt
	state.pitchRate += (Springs.Stiffness * (pitchTarget - state.pitch) - Springs.Damping * state.pitchRate) * dt
	state.pitch += state.pitchRate * dt
end

local function spawnCart(player)
	local character = player.Character
	local humanoid = character and character:FindFirstChild("Humanoid")
	if not humanoid or humanoid.Health <= 0 then
		return
	end
	for model, state in pairs(carts) do
		if state.owner == player then
			if humanoid.SeatPart == state.seat then
				humanoid.Sit = false
				task.wait(0.1)
			end
			removeCart(model)
		end
	end
	local spawnFrame = sample(SPAWN_AT)
	for model, state in pairs(carts) do
		local at = state.mode == "wrecked" and state.root.Position or currentBase(state).Position
		if (at - spawnFrame.Position).Magnitude < Ride.SpawnClearance then
			if state.seat.Occupant then
				tell(player, Messages.StationBusy)
				return
			end
			removeCart(model)
		end
	end

	local model, parts, seat, root = buildCart(player)
	local state = {
		owner = player,
		model = model,
		parts = parts,
		seat = seat,
		root = root,
		axle = AXLE,
		mode = "rails",
		s = SPAWN_AT,
		v = 0,
		seg = 1,
		accel = 0,
		load = GRAVITY,
		side = 0,
		slip = nil,
		pos = nil,
		vel = nil,
		airTime = 0,
		trackFrame = nil,
		tip = 0,
		tipRate = 0,
		tipSide = -1,
		roll = 0,
		rollRate = 0,
		pitch = 0,
		pitchRate = 0,
		spin = 0,
		spinRate = 0,
		shift = 0,
		jolt = 0,
		felt = 1,
		throttle = 0,
		bestS = SPAWN_AT,
		started = nil,
		finished = false,
		emptyFor = 0,
		wreckedAt = nil,
		shown = {},
		nextReport = 0,
	}
	place(state, spawnFrame)
	model.Parent = cartsFolder
	carts[model] = state
	model:SetAttribute("Speed", 0)
	model:SetAttribute("RideTime", 0)
	model:SetAttribute("Wrecked", false)
	model:SetAttribute("G", 1)
	model:SetAttribute("State", "")
	character:PivotTo(seat.CFrame + Vector3.new(0, 3, 0))
	seat:Sit(humanoid)
end

local prompt = Instance.new("ProximityPrompt")
prompt.ActionText = Prompt.ActionText
prompt.ObjectText = Prompt.ObjectText
prompt.MaxActivationDistance = Prompt.Distance
prompt.RequiresLineOfSight = false
prompt.Parent = rideButton
prompt.Triggered:Connect(spawnCart)

CartControl.OnServerEvent:Connect(function(player, request)
	if request == "respawn" then
		spawnCart(player)
		return
	end
	for _, state in pairs(carts) do
		local humanoid, _, rider = riderOf(state)
		if rider == player then
			if request == "exit" then
				humanoid.Sit = false
			elseif type(request) == "number" then
				state.throttle = math.clamp(math.floor(request + 0.5), -1, 1)
			end
		end
	end
end)

local function autoTarget(s)
	return total - s < Auto.SlowDownFor and Auto.EndSpeed or Auto.Speed
end

local LOOK_STEP = 0.1
local LOOK_STEPS = math.max(1, math.floor(Auto.LookAhead / LOOK_STEP + 0.5))

local function obstacleAhead(state, standing)
	if #obstacles == 0 or state.mode ~= "rails" then
		return nil
	end
	local s, v = state.s, math.max(state.v, 0)
	for i = 1, LOOK_STEPS do
		if not standing then
			v = math.min(v + Auto.Accel * LOOK_STEP, math.max(autoTarget(s), v))
			s += v * LOOK_STEP
			if s >= total then
				return nil
			end
		end
		local hit = Obstacles.touching(obstacles, elapsed + i * LOOK_STEP, (sample(s)) * HIT_BOX, Flings.HitBox + Auto.Margin)
		if hit and hit.motion then
			return hit
		end
	end
	return nil
end

local function autoThrottle(state)
	local target = autoTarget(state.s)
	local hit = not AUTO_RAM and obstacleAhead(state, false)
	if hit then
		if hit ~= state.waitedFor or elapsed - state.waitedAt > 3 then
			report(state, "waiting for the " .. hit.instance.Name)
		end
		state.waitedFor, state.waitedAt = hit, elapsed
		if state.v <= 1 and obstacleAhead(state, true) then
			return -1
		end
		return state.v > 0.3 and -1 or state.v < -1 and 1 or 0
	end
	if state.v < target - 4 then
		return 1
	elseif state.v > target + 8 then
		return -1
	end
	return 0
end

local function collide()
	local onRails, wrecks = {}, {}
	for _, state in pairs(carts) do
		if state.mode == "rails" then
			table.insert(onRails, state)
		elseif state.mode == "wrecked" then
			table.insert(wrecks, state.root.Position)
		end
	end
	table.sort(onRails, function(a, b)
		return a.s < b.s
	end)
	for i = 1, #onRails - 1 do
		local a, b = onRails[i], onRails[i + 1]
		local closing = a.v - b.v
		if b.s - a.s < Crashes.CartLength and closing > 0 then
			if closing > Crashes.CartSmash then
				local frameA = sample(a.s, a.seg)
				local frameB = sample(b.s, b.seg)
				crash(a, Messages.CartCrash, frameA.LookVector * b.v + frameA.UpVector * (closing * 0.3), frameA.RightVector * 3)
				crash(b, Messages.CartRammed, frameB.LookVector * a.v + frameB.UpVector * (closing * 0.2), frameB.RightVector * -3)
			else
				local middle = (a.v + b.v) / 2
				a.v = middle - closing * Crashes.CartBump / 2
				b.v = middle + closing * Crashes.CartBump / 2
				local overlap = Crashes.CartLength - (b.s - a.s)
				a.s -= overlap / 2
				b.s += overlap / 2
				a.jolt += closing / 30
				b.jolt += closing / 30
			end
		end
	end
	for _, state in ipairs(onRails) do
		if state.mode == "rails" then
			local frame = sample(state.s, state.seg)
			for _, wreck in ipairs(wrecks) do
				local toward = wreck - frame.Position
				if toward.Magnitude < Crashes.CartLength * 0.75 and toward:Dot(frame.LookVector) * state.v > 0 then
					if math.abs(state.v) > Crashes.WreckSmash then
						crash(state, Messages.HitWreck, frame.LookVector * (state.v * 0.6) + frame.UpVector * 15)
					else
						state.v = 0
					end
					break
				end
			end
		end
	end
end

local function show(state, name, value)
	if state.shown[name] ~= value then
		state.shown[name] = value
		state.model:SetAttribute(name, value)
	end
end

local function stateCode(state)
	if state.mode == "air" and state.airTime > Hud.AirtimeAfter then
		return "air"
	elseif state.tip > Hud.TwoWheelsAt then
		return "twowheels"
	end
	return state.slip or ""
end

local sendTimer = 0
RunService.Heartbeat:Connect(function(dt)
	elapsed += dt
	dt = math.min(dt, 0.1)
	local steps = math.clamp(math.ceil(dt / MAX_STEP), 1, 8)
	local h = dt / steps
	for model, state in pairs(carts) do
		if not state.root.Parent then
			carts[model] = nil
			continue
		end

		local humanoid = riderOf(state)
		if humanoid then
			state.emptyFor = 0
		else
			state.emptyFor += dt
			if state.emptyFor > Ride.AbandonTime then
				removeCart(model)
				continue
			end
		end

		if state.mode == "wrecked" then
			if state.root.Position.Y < Ride.FallLimit or elapsed - state.wreckedAt > Ride.WreckTime then
				removeCart(model)
			elseif AUTO_RIDE and not state.replaced and elapsed - state.wreckedAt > Auto.NewCartAfter then
				state.replaced = true
				print("[AutoRide] putting " .. state.owner.Name .. " in a new cart")
				task.defer(spawnCart, state.owner)
			end
			continue
		end

		if AUTO_RAM and state.finished and not state.replaced and elapsed - state.finishedAt > Auto.RamAgainAfter then
			state.replaced = true
			print("[AutoRide] putting " .. state.owner.Name .. " in a new cart, for another go at the obstacles")
			task.defer(spawnCart, state.owner)
		end
		if AUTO_RIDE and humanoid then
			state.throttle = autoThrottle(state)
		end
		if state.throttle ~= 0 and not state.started then
			state.started = elapsed
		end

		local driving = humanoid ~= nil and not state.finished
		for _ = 1, steps do
			if state.mode == "rails" then
				stepRails(state, h, driving)
			elseif state.mode == "air" then
				stepAir(state, h)
			end
			if state.mode ~= "wrecked" then
				hitObstacles(state)
			end
			if state.mode == "wrecked" then
				break
			end
		end
		if state.mode == "wrecked" then
			continue
		end

		sway(state, dt)
		state.shift *= math.exp(-dt * Air.FlangeSteer)
		if state.mode == "air" and state.pos.Y < Ride.FallLimit then
			removeCart(model)
			continue
		end

		state.bestS = math.max(state.bestS, state.s)
		if not state.finished and not state.flung and state.started and state.s >= finishS and state.bestS > total * Ride.FinishAfter then
			finish(state)
		end

		state.felt += ((state.load / GRAVITY + state.jolt) - state.felt) * math.min(1, dt * Hud.GForceSmoothing)
		state.jolt *= math.exp(-dt * Hud.JoltFade)
		show(state, "Speed", math.floor(math.abs(state.v) + 0.5))
		show(state, "G", math.floor(state.felt * 10 + 0.5) / 10)
		show(state, "State", stateCode(state))
		if state.started and not state.finished then
			show(state, "RideTime", math.floor((elapsed - state.started) * 10) / 10)
		end
		if REPORT and humanoid and elapsed >= state.nextReport then
			state.nextReport = elapsed + Auto.ReportEvery
			report(state)
		end
	end
	collide()

	sendTimer += dt
	if sendTimer >= 1 / Ride.SendRate then
		sendTimer = 0
		local list = {}
		for model, state in pairs(carts) do
			table.insert(list, {
				model,
				state.mode,
				state.s,
				state.v,
				state.shift,
				state.tip,
				state.tipRate,
				state.tipSide,
				state.roll,
				state.pitch,
				state.spinRate,
				state.pos or Vector3.zero,
				state.vel or Vector3.zero,
			})
		end
		if #list > 0 or #obstacles > 0 then
			CartState:FireAllClients(elapsed, list)
		end
	end
end)

if AUTO_RIDE then
	local watching = {}
	local function autoRide(player)
		if watching[player] then
			return
		end
		watching[player] = true
		local function go()
			task.wait(Auto.FirstCartAfter)
			print("[AutoRide] putting " .. player.Name .. " in a cart")
			spawnCart(player)
		end
		player.CharacterAdded:Connect(function()
			task.spawn(go)
		end)
		if player.Character then
			task.spawn(go)
		end
	end
	Players.PlayerAdded:Connect(autoRide)
	for _, player in ipairs(Players:GetPlayers()) do
		autoRide(player)
	end
end

print(string.format("Cart ride ready: %d studs of track, drive it yourself", math.floor(total)))
