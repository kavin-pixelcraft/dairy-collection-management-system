import { http, setAccessToken } from './http';
import type {
  ApiSuccessResponse,
  AuthUser,
  ChangePasswordPayload,
  CreateUserPayload,
  LoginPayload,
  LoginResponseData,
  UpdateProfilePayload,
} from '../types/api';

export async function loginRequest(payload: LoginPayload): Promise<LoginResponseData> {
  const res = await http.post<ApiSuccessResponse<LoginResponseData>>('/auth/login', payload);
  setAccessToken(res.data.data.accessToken);
  return res.data.data;
}

export async function refreshSessionRequest(): Promise<LoginResponseData> {
  const res = await http.post<ApiSuccessResponse<LoginResponseData>>('/auth/refresh');
  setAccessToken(res.data.data.accessToken);
  return res.data.data;
}

export async function logoutRequest(): Promise<void> {
  try {
    await http.post('/auth/logout');
  } finally {
    setAccessToken(null);
  }
}

export async function getMeRequest(): Promise<AuthUser> {
  const res = await http.get<ApiSuccessResponse<AuthUser>>('/auth/me');
  return res.data.data;
}

export async function changePasswordRequest(payload: ChangePasswordPayload): Promise<string> {
  const res = await http.patch<ApiSuccessResponse<null>>('/auth/change-password', payload);
  setAccessToken(null);
  return res.data.message;
}

export async function updateProfileRequest(payload: UpdateProfilePayload): Promise<AuthUser> {
  const res = await http.patch<ApiSuccessResponse<AuthUser>>('/auth/profile', payload);
  return res.data.data;
}

export async function listUsersRequest(): Promise<AuthUser[]> {
  const res = await http.get<ApiSuccessResponse<AuthUser[]>>('/auth/users');
  return res.data.data;
}

export async function createUserRequest(payload: CreateUserPayload): Promise<AuthUser> {
  const res = await http.post<ApiSuccessResponse<AuthUser>>('/auth/users', payload);
  return res.data.data;
}

export async function updateUserStatusRequest(
  userId: string,
  isActive: boolean
): Promise<AuthUser> {
  const res = await http.patch<ApiSuccessResponse<AuthUser>>(`/auth/users/${userId}/status`, {
    isActive,
  });
  return res.data.data;
}
