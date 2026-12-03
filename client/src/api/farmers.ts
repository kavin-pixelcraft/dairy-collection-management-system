import { notifyDashboardDataChanged } from '../utils/dashboardEvents';
import { http } from './http';
import type {
  ApiSuccessResponse,
  Farmer,
  FarmerDetailResponse,
  FarmerMutationPayload,
  FarmerMutationResult,
  FarmerStatus,
  ListFarmersParams,
  PaginationMeta,
} from '../types/api';

export async function listFarmersRequest(
  params: ListFarmersParams
): Promise<{ items: Farmer[]; meta: PaginationMeta }> {
  const res = await http.get<ApiSuccessResponse<Farmer[]>>('/farmers', { params });
  return {
    items: res.data.data,
    meta: res.data.meta ?? { page: 1, limit: 10, total: res.data.data.length, totalPages: 1 },
  };
}

export async function getFarmerDetailRequest(id: string): Promise<FarmerDetailResponse> {
  const res = await http.get<ApiSuccessResponse<FarmerDetailResponse>>(`/farmers/${id}`);
  return res.data.data;
}

export async function createFarmerRequest(
  payload: FarmerMutationPayload
): Promise<FarmerMutationResult> {
  const res = await http.post<ApiSuccessResponse<FarmerMutationResult>>('/farmers', payload);
  notifyDashboardDataChanged();
  return res.data.data;
}

export async function updateFarmerRequest(
  id: string,
  payload: Partial<FarmerMutationPayload>
): Promise<FarmerMutationResult> {
  const res = await http.patch<ApiSuccessResponse<FarmerMutationResult>>(`/farmers/${id}`, payload);
  notifyDashboardDataChanged();
  return res.data.data;
}

export async function updateFarmerStatusRequest(
  id: string,
  status: FarmerStatus
): Promise<Farmer> {
  const res = await http.patch<ApiSuccessResponse<Farmer>>(`/farmers/${id}/status`, { status });
  notifyDashboardDataChanged();
  return res.data.data;
}
