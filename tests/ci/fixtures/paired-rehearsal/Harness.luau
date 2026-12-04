--!strict

const load = require

--- Measures the known fixture workload; both variants must produce the same checksum.
local function run(subject: ModuleScript): { [string]: number }
	const work: (number) -> number = load(subject)
	local total = 0
	const start = os.clock()
	for index = 1, 8192 do
		total += work(index)
	end
	const elapsed = os.clock() - start
	assert(total == 67125248 and elapsed > 0)
	return { seconds = elapsed }
end

return table.freeze({ Run = run })
