local folder = script.Parent
local Track = require(folder:WaitForChild("TrackData"))
local Settings = require(folder:WaitForChild("Settings"))

local CartTrack = {}

local function strict(t, path)
	pcall(setmetatable, t, {
		__index = function(_, key)
			error(string.format("CartRide: Settings.%s%s is missing. Add it to ReplicatedStorage.CartRide.Settings.", path, tostring(key)), 2)
		end,
	})
	return t
end
for name, group in pairs(Settings) do
	if type(group) == "table" then
		strict(group, name .. ".")
	end
end
CartTrack.Settings = strict(Settings, "")

local RAIL_TOP = Track.railTop
local HALF_GAUGE = Track.halfGauge
CartTrack.RAIL_TOP = RAIL_TOP
CartTrack.HALF_GAUGE = HALF_GAUGE
CartTrack.TIPPING_POINT = math.atan(HALF_GAUGE / Settings.Tipping.CentreHeight)

local points = Track.points
local banks = Track.banks
local count = #points
local dist = { 0 }
for i = 2, count do
	dist[i] = dist[i - 1] + math.max((points[i] - points[i - 1]).Magnitude, 1e-6)
end
local total = dist[count]
CartTrack.points = points
CartTrack.dist = dist
CartTrack.count = count
CartTrack.total = total
CartTrack.finish = Track.finish

local bends = {}
do
	local raw = {}
	for i = 1, count do
		if i == 1 or i == count then
			raw[i] = Vector3.zero
		else
			local a, b = points[i] - points[i - 1], points[i + 1] - points[i]
			raw[i] = (b.Unit - a.Unit) * (2 / (a.Magnitude + b.Magnitude))
		end
	end
	for i = 1, count do
		local sum, weight = Vector3.zero, 0
		for k = -2, 2 do
			if raw[i + k] then
				sum += raw[i + k] * (3 - math.abs(k))
				weight += 3 - math.abs(k)
			end
		end
		bends[i] = sum / weight
	end
end

local function locate(s, guess)
	local i = math.clamp(guess or 1, 1, count - 1)
	while i < count - 1 and dist[i + 1] < s do
		i += 1
	end
	while i > 1 and dist[i] > s do
		i -= 1
	end
	return i, math.clamp((s - dist[i]) / (dist[i + 1] - dist[i]), 0, 1)
end

function CartTrack.sample(s, guess)
	local i, t = locate(s, guess)
	local p0 = points[math.max(1, i - 1)]
	local p1 = points[i]
	local p2 = points[i + 1]
	local p3 = points[math.min(count, i + 2)]
	local b = p2 - p0
	local c = p0 * 2 - p1 * 5 + p2 * 4 - p3
	local d = p1 * 3 - p0 - p2 * 3 + p3
	local pos = (p1 * 2 + b * t + c * (t * t) + d * (t * t * t)) * 0.5
	local d1 = (b + c * (2 * t) + d * (3 * t * t)) * 0.5
	local tangent = d1.Unit
	local bend = bends[i]:Lerp(bends[i + 1], t)
	bend -= tangent * bend:Dot(tangent)
	local bank = banks[i] + (banks[i + 1] - banks[i]) * t
	return CFrame.lookAt(pos, pos + tangent) * CFrame.Angles(0, 0, -math.rad(bank)), bend, i
end
local sample = CartTrack.sample

function CartTrack.project(pos, guess)
	local bestGap, bestS = math.huge, 0
	for j = math.max(1, guess - 8), math.min(count - 1, guess + 8) do
		local a, ab = points[j], points[j + 1] - points[j]
		local t = math.clamp((pos - a):Dot(ab) / ab:Dot(ab), 0, 1)
		local gap = (a + ab * t - pos).Magnitude
		if gap < bestGap then
			bestGap, bestS = gap, dist[j] + (dist[j + 1] - dist[j]) * t
		end
	end
	for _ = 1, 2 do
		local frame = sample(bestS, guess)
		bestS = math.clamp(bestS - frame:PointToObjectSpace(pos).Z, 0, total)
	end
	return bestS
end

function CartTrack.place(entries, base, pose)
	if pose.tip > 0 then
		local x = HALF_GAUGE * pose.tipSide
		local angle = pose.tipSide < 0 and pose.tip or -pose.tip
		base = base * CFrame.new(x, RAIL_TOP, 0) * CFrame.Angles(0, 0, angle) * CFrame.new(-x, -RAIL_TOP, 0)
	end
	local frame = base * CFrame.new(pose.shift, 0, 0)
	local axle = CFrame.new(0, pose.axle, 0)
	local body = frame * axle * CFrame.Angles(pose.pitch, 0, pose.roll) * axle:Inverse()
	local spin = CFrame.Angles(pose.spin, 0, 0)
	for _, entry in ipairs(entries) do
		if entry.kind == "wheel" then
			entry.part.CFrame = frame * entry.offset * spin
		elseif entry.kind == "gear" then
			entry.part.CFrame = frame * entry.offset
		else
			entry.part.CFrame = body * entry.offset
		end
	end
end

function CartTrack.fill(text, values)
	return (string.gsub(text, "{(%w+)}", function(key)
		local value = values[key]
		return value ~= nil and tostring(value) or nil
	end))
end

return CartTrack
