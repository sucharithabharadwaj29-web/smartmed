
const bwipjs = require('bwip-js');
const fs = require('fs');
const path = require('path');

const outputDir = path.join(__dirname, 'test-barcodes');

const medicines = [
  {
    name: 'Paracetamol 650',
    gtin: '08901234567890',
    expiry: '270630',
    batch: 'PCMTEST01',
  },
  {
    name: 'Metformin 500',
    gtin: '08901234567906',
    expiry: '270930',
    batch: 'METTEST02',
  },
  {
    name: 'Amoxiclav 625',
    gtin: '08901234567913',
    expiry: '271231',
    batch: 'AMC TEST03'.replace(' ', ''),
  },
  {
    name: 'Cetirizine 10',
    gtin: '08901234567920',
    expiry: '270331',
    batch: 'CTZTEST04',
  },
  {
    name: 'Aspirin 75 - Expired Test',
    gtin: '08901234567937',
    expiry: '251231',
    batch: 'ASPTEST05',
  },
  {
    name: 'Amlodipine 5 - Expiring Soon Test',
    gtin: '08901234567944',
    expiry: '261220',
    batch: 'AMLTEST06',
  },
];

async function generate() {
  fs.mkdirSync(outputDir, { recursive: true });

  for (let i = 0; i < medicines.length; i++) {
    const med = medicines[i];

    const gs1Data =
      `(01)${med.gtin}` +
      `(17)${med.expiry}` +
      `(10)${med.batch}`;

    const png = await bwipjs.toBuffer({
      bcid: 'gs1datamatrix',
      text: gs1Data,
      scale: 5,
      padding: 10,
      backgroundcolor: 'FFFFFF',
      barcolor: '000000',
    });

    const filename = `medicine_${i + 1}.png`;

    fs.writeFileSync(path.join(outputDir, filename), png);

    console.log(`Generated: ${filename} | ${med.name}`);
    console.log(`GS1 data: ${gs1Data}`);
  }

  console.log('\nAll 6 GS1 DataMatrix images generated.');
}

generate().catch((error) => {
  console.error('Barcode generation failed:', error);
  process.exit(1);
});
