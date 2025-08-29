import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";

const DB_PATH = path.resolve("data/users.json");

function readDb(){
  if(!fs.existsSync(DB_PATH)) return [];
  try { return JSON.parse(fs.readFileSync(DB_PATH,"utf-8")||"[]"); } catch{ return []; }
}

function writeDb(users){
  fs.writeFileSync(DB_PATH, JSON.stringify(users,null,2));
}

export function findUserByEmail(email){
  return readDb().find(u=>u.email.toLowerCase()===email.toLowerCase());
}

export function createUser({ email, password }){
  const users = readDb();
  if(users.find(u=>u.email.toLowerCase()===email.toLowerCase())) throw new Error("Email already registered");
  const hash = bcrypt.hashSync(password, 10);
  const user = { id: String(Date.now()), email, hash, isPro: false };
  users.push(user); writeDb(users);
  return user;
}

export function setUserPro(email, value){
  const users = readDb();
  const idx = users.findIndex(u=>u.email.toLowerCase()===email.toLowerCase());
  if(idx>=0){ users[idx].isPro = value; writeDb(users); return users[idx]; }
  return null;
}

export function verifyPassword(user, password){
  return bcrypt.compareSync(password, user.hash);
}

export function signToken(user){
  const payload = { sub:user.id, email:user.email, isPro: !!user.isPro };
  return jwt.sign(payload, process.env.JWT_SECRET || "dev", { expiresIn: "7d" });
}

export function authMiddleware(req,res,next){
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if(!token) return res.status(401).json({ error:"Missing token" });
  try{
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "dev");
    req.user = decoded;
    next();
  }catch(e){
    return res.status(401).json({ error:"Invalid token" });
  }
}
