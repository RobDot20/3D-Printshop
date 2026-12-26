// apps/api/prisma/seed.js
import prisma from '../src/lib/prisma.js';

async function upsertFilament(data) {
  const existing = await prisma.filament.findFirst({
    where: {
      name: data.name,
      brand: data.brand,
      materialType: data.materialType,
    },
  });

  if (existing) {
    return prisma.filament.update({
      where: { id: existing.id },
      data,
    });
  }

  return prisma.filament.create({ data });
}

async function main() {
  console.log('Seeding printshop-db...');

  const plaBlack = await upsertFilament({
    name: 'Matte Galaxy Black',
    brand: 'Polymaker',
    materialType: 'PLA',
    colorHex: '#1E1E1E',
    pricePerGram: 0.15,
    densityGPerCm3: 1.24,
    nozzleTempC: 210,
    bedTempC: 60,
    spoolWeightG: 1000,
    inStock: true,
  });

  const petgOrange = await upsertFilament({
    name: 'Prusa Orange',
    brand: 'Prusament',
    materialType: 'PETG',
    colorHex: '#FF6B00',
    pricePerGram: 0.18,
    densityGPerCm3: 1.27,
    nozzleTempC: 240,
    bedTempC: 80,
    spoolWeightG: 1000,
    inStock: true,
  });

  await prisma.catalogModel.upsert({
    where: { slug: 'articulated-flexi-dragon' },
    update: {},
    create: {
      title: 'Articulated Flexi Dragon',
      slug: 'articulated-flexi-dragon',
      description: 'Print-in-place articulated dragon. Zero assembly required.',
      category: 'Desk Toys',
      stlFilePath: '/data/catalog/flexi_dragon.stl',
      fileFormat: 'stl',
      thumbnailUrl: '/data/catalog/thumbnails/flexi_dragon.webp',
      basePrice: 45.0,
      estimatedWeightG: 68.5,
      estimatedTimeSec: 16200,
      dimensionsMm: { x: 145, y: 95, z: 32 },
      popularityScore: 42,
      isFeatured: true,
      isActive: true,
    },
  });

  await prisma.catalogModel.upsert({
    where: { slug: 'honeycomb-desk-organizer' },
    update: {},
    create: {
      title: 'Honeycomb Desk Organizer',
      slug: 'honeycomb-desk-organizer',
      description: 'Modular hexagonal pen, SD card, and USB drive holder.',
      category: 'Organizers',
      stlFilePath: '/data/catalog/honeycomb_organizer.stl',
      fileFormat: 'stl',
      thumbnailUrl: '/data/catalog/thumbnails/honeycomb_organizer.webp',
      basePrice: 28.0,
      estimatedWeightG: 42.0,
      estimatedTimeSec: 9000,
      dimensionsMm: { x: 110, y: 80, z: 95 },
      popularityScore: 27,
      isFeatured: true,
      isActive: true,
    },
  });

  console.log('Seeded filaments and catalog models:', {
    plaBlackId: plaBlack.id,
    petgOrangeId: petgOrange.id,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
