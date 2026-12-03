import { http } from './http';
import type { ApiSuccessResponse, DashboardSummary } from '../types/api';

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const res = await http.get<ApiSuccessResponse<DashboardSummary>>('/dashboard/summary', {
    headers: {
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    },
    params: {
      _ts: Date.now(),
    },
  });
  return res.data.data;
}
