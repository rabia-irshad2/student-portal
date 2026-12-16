const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist', 'student');
const files = [
  ['index.html', 'index.html'],
  ['assets/css/styles.css', 'assets/css/styles.css'],
  ['assets/js/antiCheat.js', 'assets/js/antiCheat.js'],
  ['assets/js/exam.js', 'assets/js/exam.js'],
  ['assets/js/storage-static.js', 'assets/js/storage.js'],
  ['dataset/true_false.json', 'dataset/true_false.json'],
  ['dataset/single_choice.json', 'dataset/single_choice.json'],
  ['dataset/multiple_choice.json', 'dataset/multiple_choice.json']
];

async function build() {
  await fs.rm(output, { recursive: true, force: true });
  for (const [source, destination] of files) {
    const destinationPath = path.join(output, destination);
    await fs.mkdir(path.dirname(destinationPath), { recursive: true });
    await fs.copyFile(path.join(root, source), destinationPath);
  }
  console.log(`Student portal built in ${path.relative(root, output)}.`);
}

build().catch(error => {
  console.error('Unable to build the student portal:', error);
  process.exitCode = 1;
});
