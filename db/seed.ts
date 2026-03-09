import { PrismaClient, AssetType, Platform } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding AdLab database...");

  // 1. Create default workspace
  const workspace = await prisma.workspace.create({
    data: {
      name: "AdLab Default",
    },
  });
  console.log(`Created workspace: ${workspace.name} (${workspace.id})`);

  // 2. Create sample campaign
  const campaign = await prisma.campaign.create({
    data: {
      workspaceId: workspace.id,
      name: "Mokobara Test Campaign",
      description:
        "A/B test for Mokobara travel gear creatives across Meta placements",
      dryRun: true,
      budget: 10000,
      currency: "INR",
      platform: Platform.META,
      testWindowHrs: 72,
      minImpressions: 1000,
    },
  });
  console.log(`Created campaign: ${campaign.name} (${campaign.id})`);

  // 3. Create 5 mock creatives
  const creatives = await Promise.all([
    prisma.creative.create({
      data: {
        campaignId: campaign.id,
        fileName: "mokobara-backpack-1080x1080.jpg",
        fileSize: 245_760, // ~240 KB
        assetType: AssetType.IMAGE,
        mimeType: "image/jpeg",
        storagePath: `creatives/${campaign.id}/mokobara-backpack-1080x1080.jpg`,
        width: 1080,
        height: 1080,
        copyText: "Travel smarter with Mokobara. Premium backpacks for modern explorers.",
        ctaText: "Shop Now",
        metadata: {
          format: "feed_square",
          placement: "instagram_feed",
          colorProfile: "sRGB",
          compression: "lossy",
        },
      },
    }),
    prisma.creative.create({
      data: {
        campaignId: campaign.id,
        fileName: "mokobara-luggage-story-9x16.jpg",
        fileSize: 312_400, // ~305 KB
        assetType: AssetType.IMAGE,
        mimeType: "image/jpeg",
        storagePath: `creatives/${campaign.id}/mokobara-luggage-story-9x16.jpg`,
        width: 1080,
        height: 1920,
        copyText: "Your next trip deserves Mokobara. Cabin-friendly luggage, built to last.",
        ctaText: "Learn More",
        metadata: {
          format: "story_vertical",
          placement: "instagram_story",
          colorProfile: "sRGB",
          compression: "lossy",
        },
      },
    }),
    prisma.creative.create({
      data: {
        campaignId: campaign.id,
        fileName: "mokobara-weekender-lifestyle-1200x628.png",
        fileSize: 487_200, // ~476 KB
        assetType: AssetType.IMAGE,
        mimeType: "image/png",
        storagePath: `creatives/${campaign.id}/mokobara-weekender-lifestyle-1200x628.png`,
        width: 1200,
        height: 628,
        copyText: "Weekend getaway? Pack it all in the Mokobara Weekender.",
        ctaText: "Shop Now",
        metadata: {
          format: "landscape_link",
          placement: "facebook_feed",
          colorProfile: "sRGB",
          compression: "lossless",
        },
      },
    }),
    prisma.creative.create({
      data: {
        campaignId: campaign.id,
        fileName: "mokobara-transit-collection-reel-9x16.mp4",
        fileSize: 8_540_000, // ~8.1 MB
        assetType: AssetType.VIDEO,
        mimeType: "video/mp4",
        storagePath: `creatives/${campaign.id}/mokobara-transit-collection-reel-9x16.mp4`,
        width: 1080,
        height: 1920,
        durationSec: 15.0,
        copyText: "Move through the city in style. The Mokobara Transit Collection.",
        ctaText: "Watch More",
        metadata: {
          format: "reel_vertical",
          placement: "instagram_reels",
          codec: "h264",
          fps: 30,
          bitrate: "4.5 Mbps",
        },
      },
    }),
    prisma.creative.create({
      data: {
        campaignId: campaign.id,
        fileName: "mokobara-hardsided-cabin-1080x1080.jpg",
        fileSize: 198_600, // ~194 KB
        assetType: AssetType.IMAGE,
        mimeType: "image/jpeg",
        storagePath: `creatives/${campaign.id}/mokobara-hardsided-cabin-1080x1080.jpg`,
        width: 1080,
        height: 1080,
        copyText: "Hard on the outside, soft on your belongings. Mokobara hard-sided cabin luggage.",
        ctaText: "Buy Now",
        metadata: {
          format: "feed_square",
          placement: "facebook_feed",
          colorProfile: "sRGB",
          compression: "lossy",
        },
      },
    }),
  ]);

  console.log(`Created ${creatives.length} creatives:`);
  for (const c of creatives) {
    console.log(`  - ${c.fileName} (${c.assetType}, ${(c.fileSize / 1024).toFixed(0)} KB)`);
  }

  console.log("\nSeed completed successfully!");
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
