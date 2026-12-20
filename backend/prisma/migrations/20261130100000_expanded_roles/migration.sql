-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Role" ADD VALUE 'SUPER_ADMINISTRATOR';
ALTER TYPE "Role" ADD VALUE 'ADMISSION_OFFICER';
ALTER TYPE "Role" ADD VALUE 'BURSAR';
ALTER TYPE "Role" ADD VALUE 'TRANSPORT_MANAGER';
ALTER TYPE "Role" ADD VALUE 'HR_MANAGER';
ALTER TYPE "Role" ADD VALUE 'STOREKEEPER';
