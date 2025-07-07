import { json } from '@sveltejs/kit';
import { writeFile, readFile, readdir, unlink } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const dataDir = join(__dirname, '../../../../data');

export async function GET() {
  try {
    const files = await readdir(dataDir);
    const repertoireFiles = files.filter(file => file.endsWith('.json'));
    
    const repertoires = [];
    for (const file of repertoireFiles) {
      try {
        const content = await readFile(join(dataDir, file), 'utf-8');
        const repertoire = JSON.parse(content);
        repertoires.push(repertoire);
      } catch (error) {
        console.error(`Error reading file ${file}:`, error);
      }
    }
    
    return json(repertoires);
  } catch (error) {
    console.error('Error loading repertoires:', error);
    return json({ error: 'Failed to load repertoires' }, { status: 500 });
  }
}

export async function POST({ request }) {
  try {
    const repertoire = await request.json();
    
    if (!repertoire.id || !repertoire.name) {
      return json({ error: 'Repertoire must have id and name' }, { status: 400 });
    }
    
    const filename = `${repertoire.id}.json`;
    const filepath = join(dataDir, filename);
    
    await writeFile(filepath, JSON.stringify(repertoire, null, 2), 'utf-8');
    
    return json({ success: true, filename });
  } catch (error) {
    console.error('Error saving repertoire:', error);
    return json({ error: 'Failed to save repertoire' }, { status: 500 });
  }
}

export async function DELETE({ request }) {
  try {
    const { id } = await request.json();
    
    if (!id) {
      return json({ error: 'Repertoire ID is required' }, { status: 400 });
    }
    
    const filename = `${id}.json`;
    const filepath = join(dataDir, filename);
    
    await unlink(filepath);
    
    return json({ success: true });
  } catch (error) {
    console.error('Error deleting repertoire:', error);
    return json({ error: 'Failed to delete repertoire' }, { status: 500 });
  }
} 