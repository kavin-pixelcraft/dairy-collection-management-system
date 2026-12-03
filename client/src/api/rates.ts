import { http } from './http';
import type {
  ApiSuccessResponse,
  ListRatesResponse,
  MilkRateRule,
  MilkType,
  PublishMilkRatePayload,
  RateMatrixResponse,
} from '../types/api';

export async function listRatesRequest(milkType: 'all' | MilkType = 'all'): Promise<ListRatesResponse> {
  const res = await http.get<ApiSuccessResponse<ListRatesResponse>>('/rates', {
    params: { milkType },
  });
  return res.data.data;
}

export async function getRateMatrixRequest(
  milkType: MilkType,
  rateRuleId?: string
): Promise<RateMatrixResponse> {
  const res = await http.get<ApiSuccessResponse<RateMatrixResponse>>('/rates/matrix', {
    params: { milkType, ...(rateRuleId ? { rateRuleId } : {}) },
  });
  return res.data.data;
}

export async function publishRateRequest(
  payload: PublishMilkRatePayload
): Promise<MilkRateRule> {
  const res = await http.post<ApiSuccessResponse<MilkRateRule>>('/rates', payload);
  return res.data.data;
}

export async function initDefaultRateRulesRequest(): Promise<{ createdTypes: MilkType[] }> {
  const res = await http.post<ApiSuccessResponse<{ createdTypes: MilkType[] }>>(
    '/rates/init-defaults'
  );
  return res.data.data;
}
