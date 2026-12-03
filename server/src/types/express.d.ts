import { Types } from 'mongoose';
import { UserRole } from '../constants';

export interface AuthenticatedUser {
  id: string;
  dairyId: Types.ObjectId;
  role: UserRole;
  sessionId: string;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      tenantId?: Types.ObjectId;
      user?: AuthenticatedUser;
    }
  }
}

export {};
