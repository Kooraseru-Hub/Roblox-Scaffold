--!strict

-- The paired runner injects a fresh ModuleScript for each revision.
const load: (ModuleScript) -> unknown = require

--- Measures the example source module with a real Roblox Instance operation.
local function run(subject: ModuleScript): { [string]: number }
	const candidate = load(subject)
	assert(type(candidate) == "function")
	const example = candidate :: () -> string
	const fixture = Instance.new("Folder")
	fixture:SetAttribute("Value", "Example")
	local matches = 0
	const started = os.clock()
	for _ = 1, 8192 do
		if example() == fixture:GetAttribute("Value") then
			matches += 1
		end
	end
	const elapsed = os.clock() - started
	fixture:Destroy()
	assert(matches == 8192 and elapsed > 0)
	return { ["example.seconds"] = elapsed }
end

return table.freeze({ Run = run })
