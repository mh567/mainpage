import sharp from 'sharp';

export async function GET() {
  const avatar = await sharp('public/avatar.png').resize(192, 192).webp({ quality: 86 }).toBuffer();
  return new Response(new Uint8Array(avatar), { headers: { 'Content-Type': 'image/webp' } });
}
