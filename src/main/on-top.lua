-- Keeps the picture visible. mpv draws into a child of LocalFlix's video window, where Chromium has a child
-- window of its own. Whichever was made last lies on top, and Chromium makes a new one when it likes, so the
-- picture could end up behind a black surface. This puts mpv's window back on top whenever that happens.
local ok, ffi = pcall(require, 'ffi')
if not ok or ffi.os ~= 'Windows' then return end
ffi.cdef [[
  void* GetTopWindow(void* parent);
  void* GetParent(void* window);
  int SetWindowPos(void* window, void* after, int x, int y, int w, int h, unsigned int flags);
]]
local user32 = ffi.load('user32')
local KEEP = 0x1 + 0x2 + 0x10 -- size, position and focus stay as they are

mp.add_periodic_timer(0.1, function()
  local id = mp.get_property_number('window-id')
  if not id then return end
  local window = ffi.cast('void*', ffi.cast('intptr_t', id))
  local parent = user32.GetParent(window)
  if parent ~= nil and user32.GetTopWindow(parent) ~= window then user32.SetWindowPos(window, nil, 0, 0, 0, 0, KEEP) end
end)
