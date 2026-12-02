-- Tick-box options can be drawn together as one section of the picker.
--
-- A product with several optional extras (an ethernet port, frosted glass,
-- wheels) had one numbered section per extra, each holding a single tick box.
-- Options that share a group label are now drawn as one section under that
-- label, a tick box per extra. Display only: each extra is still its own
-- two-value option underneath, so variations, prices and stock are unchanged.
-- NULL (every existing option) draws the option on its own, as before.
ALTER TABLE "svr_options" ADD COLUMN IF NOT EXISTS "group_label" TEXT;
