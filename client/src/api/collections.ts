import { notifyDashboardDataChanged } from '../utils/dashboardEvents';
import { http } from './http';
import type {
  ApiSuccessResponse,
  CollectionListSummary,
  CollectionQuoteResult,
  CreateCollectionPayload,
  ListCollectionsParams,
  MilkCollectionRecord,
  MilkType,
  PaginationMeta,
  RatesStatusResponse,
  UpdateCollectionPayload,
} from '../types/api';

export async function listCollectionsRequest(params: ListCollectionsParams): Promise<{
  items: MilkCollectionRecord[];
  summary: CollectionListSummary;
  meta: PaginationMeta;
}> {
  const res = await http.get<
    ApiSuccessResponse<{ items: MilkCollectionRecord[]; summary: CollectionListSummary }>
  >('/collections', { params });
  return {
    items: res.data.data.items,
    summary: res.data.data.summary,
    meta: res.data.meta ?? {
      page: 1,
      limit: 10,
      total: res.data.data.items.length,
      totalPages: 1,
    },
  };
}

export async function quoteCollectionRequest(params: {
  milkType: MilkType;
  collectionDate?: string;
  quantityLitres: string;
  fatPercentage: string;
  snfPercentage: string;
}): Promise<CollectionQuoteResult> {
  const res = await http.get<ApiSuccessResponse<CollectionQuoteResult>>('/collections/quote', {
    params,
  });
  return res.data.data;
}

export async function getRatesStatusRequest(): Promise<RatesStatusResponse> {
  const res = await http.get<ApiSuccessResponse<RatesStatusResponse>>('/collections/rates-status');
  return res.data.data;
}

export async function initDefaultRatesRequest(): Promise<{ createdTypes: MilkType[] }> {
  const res = await http.post<ApiSuccessResponse<{ createdTypes: MilkType[] }>>(
    '/collections/init-default-rates'
  );
  return res.data.data;
}

export async function createCollectionRequest(
  payload: CreateCollectionPayload
): Promise<MilkCollectionRecord> {
  const res = await http.post<ApiSuccessResponse<MilkCollectionRecord>>('/collections', payload);
  notifyDashboardDataChanged();
  return res.data.data;
}

export async function updateCollectionRequest(
  id: string,
  payload: UpdateCollectionPayload
): Promise<MilkCollectionRecord> {
  const res = await http.patch<ApiSuccessResponse<MilkCollectionRecord>>(
    `/collections/${id}`,
    payload
  );
  notifyDashboardDataChanged();
  return res.data.data;
}

export async function voidCollectionRequest(
  id: string,
  voidReason: string
): Promise<MilkCollectionRecord> {
  const res = await http.patch<ApiSuccessResponse<MilkCollectionRecord>>(
    `/collections/${id}/void`,
    { voidReason }
  );
  notifyDashboardDataChanged();
  return res.data.data;
}
