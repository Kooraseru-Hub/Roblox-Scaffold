--!strict
const Baseline = require("./Baseline")
const Slow = require("./Slow")
type Work = (number) -> number

--- Times a fixed workload and verifies its output outside the timed loop.
local function measure(work: Work): number
	local total = 0
	const started = os.clock()
	for index = 1, 8192 do
		total += work(index)
	end
	const elapsed = os.clock() - started
	assert(total == 67125248)
	assert(elapsed > 0)
	return elapsed
end

for index = 1, 4 do
	const order = if index % 2 == 1 then { "base", "head" } else { "head", "base" }
	for _, side in order do
		const work = if side == "base" then Baseline else Slow
		print("REHEARSAL " .. tostring(index) .. " " .. tostring(side) .. " " .. string.format("%.12f", measure(work)))
	end
end
