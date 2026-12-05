-- source/Example.luau
--!strict

--- Returns the starter module value.
local function example(): string
	local value = "Example"
	for _ = 1, 32 do
		value = string.reverse(value)
	end
	return value
end

return example
