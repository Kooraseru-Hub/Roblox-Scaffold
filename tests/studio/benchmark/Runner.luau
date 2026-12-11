--!strict

export type Evidence = {[string]: any}
export type Benchmark<Context> = {
	Name: string,
	RequiresGameContext: boolean,
	Phase: string?,
	Run: (Context, Evidence) -> Evidence,
}

-- No library or workload is required until its definition is discovered.
local function Discover(folder: Instance): {Benchmark<any>}
	const modules: {ModuleScript} = {}
	for _, child in folder:GetChildren() do
		if child:IsA("ModuleScript") and child.Name:sub(-5) == ".bench" then
			table.insert(modules, child)
		end
	end
	table.sort(modules, function(a: ModuleScript, b: ModuleScript) return a.Name < b.Name end)
	const benchmarks: {Benchmark<any>} = {}
	const names: {[string]: boolean} = {}
	const load: (ModuleScript) -> any = require
	for _, module in modules do
		const benchmark = load(module)
		assert(type(benchmark) == "table" and type(benchmark.Name) == "string"
			and #benchmark.Name > 0 and type(benchmark.Run) == "function"
			and type(benchmark.RequiresGameContext) == "boolean"
			and (benchmark.Phase == nil or type(benchmark.Phase) == "string"),
			"Invalid benchmark: " .. module.Name)
		assert(not names[benchmark.Name], "Duplicate benchmark: " .. benchmark.Name)
		names[benchmark.Name] = true
		table.insert(benchmarks, benchmark)
	end
	assert(#benchmarks > 0, "No .bench modules discovered")
	return benchmarks
end

local function Run(benchmarks: {Benchmark<any>}, context: any, evidence: Evidence, phase: string?)
	for _, benchmark in benchmarks do
		if benchmark.Phase ~= phase then continue end
		const result = benchmark.Run(context, evidence)
		assert(type(result) == "table", "Benchmark must return evidence: " .. benchmark.Name)
		for key, value in result do
			assert(type(key) == "string" and evidence[key] == nil, "Duplicate or invalid evidence field: " .. tostring(key))
			evidence[key] = value
		end
	end
end

return table.freeze({Discover = Discover, Run = Run})
