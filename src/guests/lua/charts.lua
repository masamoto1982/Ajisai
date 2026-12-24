-- Chart code from Rikyu Builder (Add chart code): yours to change.
-- nice_step(max, n): the step of 1, 2 or 5 times a power of ten that marks 0 to max in at most n steps.
function nice_step(max, n)
  if max == nil then return nil end
  if max <= 0 then max = 1 end
  for k = -9, 15 do
    for _, m in ipairs({1, 2, 5}) do
      local step = m * 10.0 ^ k
      if max / step <= n then return step end
    end
  end
end

-- The highest index of a List that may have nil in it (a table's empty squares).
local function last_index(list)
  local n = 0
  for k in pairs(list or {}) do if math.type(k) == "integer" and k > n then n = k end end
  return n
end

-- The axes, grid and value labels of a chart 400 by 240 whose values reach top in steps of step.
local function chart_axes(top, step)
  local ys, texts = {}, {}
  local places = step >= 1 and 0 or step >= 0.1 and 1 or 2
  for i = 0, math.floor(top / step + 0.5) do
    ys[#ys + 1] = 216 - i * step / top * 208
    texts[#texts + 1] = number_text(i * step, places)
  end
  return {
    {rect = {48, ys, 344, 0}, line = "grey-2"},
    {text = texts, at = {44, ys}, align = "right", fill = "grey-4"},
    {path = {48, 8, 48, 216, 392, 216}, line = "grey-4"},
  }
end

-- The top of the chart and its step, for the values (nil left out), from 0 up.
local function chart_top(values, n)
  local max = 0
  for i = 1, n do if values[i] ~= nil and values[i] > max then max = values[i] end end
  local step = nice_step(max, 5)
  return math.max(math.ceil(max / step) * step, step), step
end

-- bar_chart(values, labels): a bar for each value (nil as none), its label under it (labels may be nil).
function bar_chart(values, labels)
  local n = last_index(values)
  local top, step = chart_top(values, n)
  local w = 344 / math.max(n, 1)
  local xs, ys, hs, lx = {}, {}, {}, {}
  for i = 1, n do
    local h = (values[i] or 0) / top * 208
    xs[i], ys[i], hs[i], lx[i] = 48 + (i - 1) * w + w / 10, 216 - h, h, 48 + (i - 0.5) * w
  end
  return {
    {view = {400, 240}},
    chart_axes(top, step),
    {rect = {xs, ys, w * 0.8, hs}, fill = "blue-3"},
    labels and {text = labels, at = {lx, 228}} or nil,
  }
end

-- line_chart(values, labels): a line through the values, broken where one is nil, its labels under it.
function line_chart(values, labels)
  local n = last_index(values)
  local top, step = chart_top(values, n)
  local w = 344 / math.max(n, 1)
  local drawing = {{view = {400, 240}}, chart_axes(top, step)}
  local xs, ys, lx = {}, {}, {}
  local function finish()
    if #xs > 0 then drawing[#drawing + 1] = {path = {xs, ys}, line = "blue-4", width = 2} end
    xs, ys = {}, {}
  end
  for i = 1, n do
    lx[i] = 48 + (i - 0.5) * w
    if values[i] == nil then finish() else
      xs[#xs + 1], ys[#ys + 1] = lx[i], 216 - values[i] / top * 208
    end
  end
  finish()
  if labels then drawing[#drawing + 1] = {text = labels, at = {lx, 228}} end
  return drawing
end

-- meter(value, low, high, places): a bar filled from low to high as far as value, written under it with places places.
function meter(value, low, high, places)
  local w = math.max(0, math.min(1, (value - low) / (high - low))) * 200
  return {
    {view = {200, 48}},
    {rect = {0, 4, 200, 24}, fill = "grey-1", line = "grey-3"},
    {rect = {0, 4, w, 24}, fill = "blue-3"},
    {text = number_text(value, places), at = {100, 40}},
  }
end
