-- Whether every buyable option combination is published to search engines at
-- its own address (sitemap entry, self-canonical, its own title). On by default:
-- that is how the module already behaved. Off, combination addresses fold back
-- onto the listing.
ALTER TABLE "svr_settings" ADD COLUMN IF NOT EXISTS "publish_variation_urls" BOOLEAN NOT NULL DEFAULT true;
