import 'dotenv/config'; import bcrypt from 'bcryptjs'; import {db} from './escrow.js';
const email=process.env.ADMIN_EMAIL, password=process.env.ADMIN_PASSWORD;
if(!email||!password||password.length<16)throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 16 characters)');
const passHash=await bcrypt.hash(password,12);
await db.user.upsert({where:{email},update:{passHash,role:'ADMIN',kyc:'APPROVED'},create:{email,passHash,role:'ADMIN',kyc:'APPROVED',wallet:{create:{}}}});
console.log(`Admin ready: ${email}`); await db.$disconnect();
