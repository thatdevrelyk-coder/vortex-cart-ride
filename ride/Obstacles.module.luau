local CartTrack = require(script.Parent:WaitForChild("CartTrack"))
local Defaults = CartTrack.Settings.Obstacles

local Obstacles = {}

local TAU = 2 * math.pi
local REST = "ObstacleRest"
local PARTS = "ObstacleParts"
local SHARED = "Obstacle"
local OPTIONS = { "Motion", "Distance", "Angle", "Period", "Phase" }

local function option(item, name)
	local holder = item:FindFirstChild(name)
	if holder then
		local ok, value = pcall(function()
			return holder.Value
		end)
		if ok then
			return value
		end
	end
	return item:GetAttribute(name)
end

local function motionOf(item)
	local m = option(item, "Motion")
	local text = string.lower(typeof(m) == "string" and m or item.Name)
	if string.find(text, "slide") then
		return "Slide"
	elseif string.find(text, "swing") then
		return "Swing"
	elseif string.find(text, "spin") then
		return "Spin"
	end
	return nil
end

local function isPart(x)
	return x:IsA("Part") or x:IsA("BasePart")
end

local function number(item, name, default)
	local v = option(item, name)
	return typeof(v) == "number" and v or default
end

local function resolve(item)
	local motion = motionOf(item)
	return {
		Motion = motion or "None",
		Distance = number(item, "Distance", Defaults.SlideDistance),
		Angle = number(item, "Angle", Defaults.SwingAngle),
		Period = math.max(0.2, number(item, "Period", motion == "Spin" and Defaults.SpinPeriod or Defaults.Period)),
		Phase = number(item, "Phase", 0),
	}
end

local function publish(item, options)
	for _, name in ipairs(OPTIONS) do
		item:SetAttribute(SHARED .. name, options[name])
	end
end

local function published(item)
	local options = {}
	for _, name in ipairs(OPTIONS) do
		options[name] = item:GetAttribute(SHARED .. name)
	end
	if typeof(options.Motion) ~= "string" then
		return resolve(item)
	end
	return options
end

local function partsOf(item)
	if isPart(item) then
		return { item }
	end
	local parts = {}
	if item:IsA("Model") then
		for _, d in ipairs(item:GetDescendants()) do
			if isPart(d) then
				table.insert(parts, d)
			end
		end
	end
	return parts
end

local function entryFor(item, base, options)
	local parts = partsOf(item)
	if #parts == 0 then
		return nil
	end
	base = base or (isPart(item) and item.CFrame or item:GetPivot())

	local motion = options.Motion ~= "None" and options.Motion or nil
	local entry = {
		instance = item,
		base = base,
		motion = motion,
		boxes = {},
		distance = options.Distance,
		angle = math.rad(options.Angle),
		period = options.Period,
		phase = options.Phase,
	}

	local corners = {}
	for _, part in ipairs(parts) do
		local offset = base:ToObjectSpace(part.CFrame)
		table.insert(entry.boxes, { part = part, offset = offset, size = part.Size })
		local h = part.Size / 2
		for _, sx in ipairs({ -1, 1 }) do
			for _, sy in ipairs({ -1, 1 }) do
				for _, sz in ipairs({ -1, 1 }) do
					table.insert(corners, offset * Vector3.new(h.X * sx, h.Y * sy, h.Z * sz))
				end
			end
		end
	end
	local lo, hi = corners[1], corners[1]
	for _, c in ipairs(corners) do
		lo, hi = lo:Min(c), hi:Max(c)
	end

	entry.hinge = CFrame.new((lo.X + hi.X) / 2, hi.Y, (lo.Z + hi.Z) / 2)

	local reach = 0
	for _, c in ipairs(corners) do
		if motion == "Swing" then
			reach = math.max(reach, entry.hinge.Position.Magnitude + (c - entry.hinge.Position).Magnitude)
		else
			reach = math.max(reach, c.Magnitude)
		end
	end
	if motion == "Slide" then
		reach += entry.distance / 2
	end
	entry.reach = reach
	return entry
end

function Obstacles.find(folder)
	local list = {}
	folder = folder or workspace:FindFirstChild("Obstacles")
	if folder then
		for _, item in ipairs(folder:GetChildren()) do
			local options = resolve(item)
			local entry = entryFor(item, nil, options)
			if entry then
				publish(item, options)
				item:SetAttribute(REST, entry.base)
				item:SetAttribute(PARTS, #entry.boxes)
				table.insert(list, entry)
			end
		end
	end
	return list
end

function Obstacles.add(list, item)
	for _ = 1, 100 do
		local count = item:GetAttribute(PARTS)
		if item:GetAttribute(REST) ~= nil and count ~= nil and #partsOf(item) >= count then
			break
		end
		task.wait(0.1)
	end
	local rest = item:GetAttribute(REST)
	if typeof(rest) ~= "CFrame" then
		return nil
	end
	for _, e in ipairs(list) do
		if e.instance == item then
			return e
		end
	end
	local entry = entryFor(item, rest, published(item))
	if entry then
		table.insert(list, entry)
	end
	return entry
end

function Obstacles.pose(e, t)
	local x = TAU * (t / e.period + e.phase)
	if e.motion == "Slide" then
		return e.base * CFrame.new(math.sin(x) * e.distance / 2, 0, 0)
	elseif e.motion == "Swing" then
		return e.base * e.hinge * CFrame.Angles(0, 0, math.sin(x) * e.angle) * e.hinge:Inverse()
	elseif e.motion == "Spin" then
		return e.base * CFrame.Angles(0, x % TAU, 0)
	end
	return e.base
end

function Obstacles.draw(list, t)
	for _, e in ipairs(list) do
		if e.motion and e.instance.Parent then
			local cf = Obstacles.pose(e, t)
			for _, b in ipairs(e.boxes) do
				b.part.CFrame = cf * b.offset
			end
		end
	end
end

local function boxesTouch(cfA, sizeA, cfB, sizeB)
	local axesA = { cfA.RightVector, cfA.UpVector, cfA.LookVector }
	local axesB = { cfB.RightVector, cfB.UpVector, cfB.LookVector }
	local ea = { sizeA.X / 2, sizeA.Y / 2, sizeA.Z / 2 }
	local eb = { sizeB.X / 2, sizeB.Y / 2, sizeB.Z / 2 }
	local d = cfB.Position - cfA.Position
	local function apart(axis)
		if axis.Magnitude < 1e-6 then
			return false
		end
		local ra = ea[1] * math.abs(axesA[1]:Dot(axis)) + ea[2] * math.abs(axesA[2]:Dot(axis)) + ea[3] * math.abs(axesA[3]:Dot(axis))
		local rb = eb[1] * math.abs(axesB[1]:Dot(axis)) + eb[2] * math.abs(axesB[2]:Dot(axis)) + eb[3] * math.abs(axesB[3]:Dot(axis))
		return math.abs(d:Dot(axis)) > ra + rb
	end
	for i = 1, 3 do
		if apart(axesA[i]) or apart(axesB[i]) then
			return false
		end
	end
	for i = 1, 3 do
		for j = 1, 3 do
			if apart(axesA[i]:Cross(axesB[j])) then
				return false
			end
		end
	end
	return true
end

local function nearestPoint(partCF, size, point)
	local p = partCF:PointToObjectSpace(point)
	local h = size / 2
	return partCF * Vector3.new(math.clamp(p.X, -h.X, h.X), math.clamp(p.Y, -h.Y, h.Y), math.clamp(p.Z, -h.Z, h.Z))
end

function Obstacles.touching(list, t, box, size)
	local reach = size.Magnitude / 2
	for _, e in ipairs(list) do
		if e.instance.Parent and (box.Position - e.base.Position).Magnitude <= e.reach + reach then
			local cf = Obstacles.pose(e, t)
			for _, b in ipairs(e.boxes) do
				local partCF = cf * b.offset
				if boxesTouch(box, size, partCF, b.size) then
					return e, nearestPoint(partCF, b.size, box.Position)
				end
			end
		end
	end
	return nil
end

function Obstacles.velocity(e, t, point)
	if not e.motion then
		return Vector3.zero
	end
	local h = 1 / 120
	local here = Obstacles.pose(e, t):PointToObjectSpace(point)
	return (Obstacles.pose(e, t + h) * here - Obstacles.pose(e, t - h) * here) / (2 * h)
end

return Obstacles
