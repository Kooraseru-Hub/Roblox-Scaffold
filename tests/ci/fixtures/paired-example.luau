--!strict

--- Measures the example source module with a real Roblox Instance operation.
local function run(subject: ModuleScript): { [string]: number }
	local example: () -> string = require(subject)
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
