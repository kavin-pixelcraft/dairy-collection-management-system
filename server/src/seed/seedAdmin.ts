import bcrypt from 'bcrypt';
import readline from 'readline';
import { z } from 'zod';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { getEnv } from '../config/env';
import { DairySettings, User } from '../models';
import { strongPasswordSchema } from '../validators/common';

const adminBootstrapInputSchema = z.object({
  name: z.string().trim().min(2, 'Admin name must be at least 2 characters'),
  email: z.string().trim().email('Valid admin email is required').toLowerCase(),
  password: strongPasswordSchema,
  dairyName: z.string().trim().min(2).max(120).optional(),
});

export type AdminBootstrapInput = z.infer<typeof adminBootstrapInputSchema>;

export interface AdminBootstrapResult {
  dairyId: string;
  adminId: string;
  email: string;
}

export async function bootstrapAdmin(rawInput: AdminBootstrapInput): Promise<AdminBootstrapResult> {
  const input = adminBootstrapInputSchema.parse(rawInput);

  let dairy = await DairySettings.findOne();
  if (!dairy) {
    dairy = await DairySettings.create({
      dairyName: input.dairyName ?? 'Green Valley Dairy Cooperative',
    });
  }

  const existingAdmin = await User.findOne({ dairyId: dairy._id, role: 'admin' });
  if (existingAdmin) {
    throw new Error(`An admin account already exists (${existingAdmin.email}). Aborting bootstrap.`);
  }

  const passwordHash = await bcrypt.hash(input.password, 12);

  const admin = await User.create({
    dairyId: dairy._id,
    name: input.name,
    email: input.email,
    passwordHash,
    role: 'admin',
    isActive: true,
    tokenVersion: 0,
  });

  return {
    dairyId: String(dairy._id),
    adminId: String(admin._id),
    email: admin.email,
  };
}

function promptLine(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function runCli(): Promise<void> {
  const env = getEnv();
  await connectDatabase(env.MONGODB_URI);

  try {
    const name = process.env.ADMIN_NAME?.trim() || (await promptLine('Admin Full Name: '));
    const email = process.env.ADMIN_EMAIL?.trim() || (await promptLine('Admin Email: '));
    const password =
      process.env.ADMIN_PASSWORD ||
      (await promptLine('Admin Password (min 12 chars, upper/lower/digit/symbol): '));

    const result = await bootstrapAdmin({ name, email, password });
    console.log(`[seed:admin] Created initial admin (${result.email}) for dairyId=${result.dairyId}`);
  } finally {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[seed:admin] Failed: ${message}`);
    process.exit(1);
  });
}
