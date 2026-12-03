import { http } from './http';
import type {
  ApiSuccessResponse,
  DairySettingsDto,
  UpdateDairySettingsPayload,
} from '../types/api';

export async function getDairySettingsRequest(): Promise<DairySettingsDto> {
  const res = await http.get<ApiSuccessResponse<DairySettingsDto>>('/settings');
  return res.data.data;
}

export async function updateDairySettingsRequest(
  payload: UpdateDairySettingsPayload
): Promise<DairySettingsDto> {
  const res = await http.patch<ApiSuccessResponse<DairySettingsDto>>('/settings', payload);
  return res.data.data;
}
