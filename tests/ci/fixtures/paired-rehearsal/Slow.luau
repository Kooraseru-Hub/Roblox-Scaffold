--!strict
return function(seed: number): number
	local result = 0
	for index = 1, 256 do
		result = bit32.bxor(result, bit32.band(index, seed))
	end
	assert(result >= 0)
	return seed * 2 + 1
end
