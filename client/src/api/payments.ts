import { http } from './http';
import type {
  ApiSuccessResponse,
  CreatePaymentPayload,
  CreatePaymentResponse,
  FarmerLedgerSummary,
  LedgerSummaryParams,
  ListPaymentsParams,
  ListPaymentsResponse,
  MonthlyStatementResponse,
  PaginationMeta,
  PaymentRecord,
  ReversePaymentResponse,
} from '../types/api';

export async function listPaymentsRequest(
  params: ListPaymentsParams = {}
): Promise<{ data: ListPaymentsResponse; meta: PaginationMeta }> {
  const res = await http.get<ApiSuccessResponse<ListPaymentsResponse>>('/payments', { params });
  return {
    data: res.data.data,
    meta: res.data.meta ?? {
      page: params.page ?? 1,
      limit: params.limit ?? 10,
      total: res.data.data.items.length,
      totalPages: 1,
    },
  };
}

export async function getFarmerLedgerRequest(
  params: LedgerSummaryParams = {}
): Promise<FarmerLedgerSummary> {
  const res = await http.get<ApiSuccessResponse<FarmerLedgerSummary>>('/payments/ledger', {
    params,
  });
  return res.data.data;
}

export async function getFarmerMonthlyStatementRequest(
  farmerId: string,
  month?: string
): Promise<MonthlyStatementResponse> {
  const res = await http.get<ApiSuccessResponse<MonthlyStatementResponse>>(
    `/payments/farmers/${farmerId}/statement`,
    { params: month ? { month } : undefined }
  );
  return res.data.data;
}

export async function getPaymentByIdRequest(id: string): Promise<PaymentRecord> {
  const res = await http.get<ApiSuccessResponse<PaymentRecord>>(`/payments/${id}`);
  return res.data.data;
}

export async function createPaymentRequest(
  payload: CreatePaymentPayload
): Promise<CreatePaymentResponse> {
  const res = await http.post<ApiSuccessResponse<CreatePaymentResponse>>('/payments', payload);
  return res.data.data;
}

export async function reversePaymentRequest(
  id: string,
  reversalReason: string
): Promise<ReversePaymentResponse> {
  const res = await http.post<ApiSuccessResponse<ReversePaymentResponse>>(
    `/payments/${id}/reverse`,
    { reversalReason }
  );
  return res.data.data;
}
