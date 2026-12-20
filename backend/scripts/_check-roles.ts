import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const users = await prisma.user.findMany({
  where: {
    email: {
      in: [
        "admin@meridian.academy",
        "administrator@meridian.academy",
        "bursar@meridian.academy",
        "transport@meridian.academy",
        "admission@meridian.academy",
        "hr@meridian.academy",
        "store@meridian.academy",
        "games@meridian.academy",
      ],
    },
  },
  select: { email: true, role: true, isActive: true, mustChangePassword: true },
  orderBy: { email: "asc" },
});
console.log(JSON.stringify(users, null, 2));

const stray = await prisma.user.findMany({
  where: { email: { startsWith: "assistant." } },
  select: { id: true, email: true, role: true },
});
console.log("stray:", JSON.stringify(stray, null, 2));

await prisma.$disconnect();
