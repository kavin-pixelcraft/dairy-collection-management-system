import { http } from './http';
import type {
  ApiSuccessResponse,
  CowVsBuffaloReportResponse,
  FarmerWiseCollectionReportResponse,
  MilkQualityReportResponse,
  PaymentReportResponse,
  PendingPaymentReportResponse,
  PeriodCollectionReportResponse,
  ReportFilterParams,
  ReportType,
} from '../types/api';

function cleanParams(params: ReportFilterParams): Record<string, string | boolean> {
  const cleaned: Record<string, string | boolean> = {};
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '') {
      cleaned[key] = val;
    }
  }
  return cleaned;
}

function parseFilenameFromHeader(
  headerValue: string | undefined,
  fallbackFilename: string
): string {
  if (!headerValue) return fallbackFilename;

  const utfMatch = /filename\*=UTF-8''([^;\r\n]+)/i.exec(headerValue);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim()).replace(/[^a-zA-Z0-9._-]/g, '_');
    } catch {
      return fallbackFilename;
    }
  }

  const asciiMatch = /filename="?([^";\r\n]+)"?/i.exec(headerValue);
  if (asciiMatch?.[1]) {
    return asciiMatch[1].trim().replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  return fallbackFilename;
}

export async function fetchDailyCollectionsReport(
  params: ReportFilterParams
): Promise<PeriodCollectionReportResponse> {
  const res = await http.get<ApiSuccessResponse<PeriodCollectionReportResponse>>(
    '/reports/daily-collections',
    { params: cleanParams(params) }
  );
  return res.data.data;
}

export async function fetchMonthlyCollectionsReport(
  params: ReportFilterParams
): Promise<PeriodCollectionReportResponse> {
  const res = await http.get<ApiSuccessResponse<PeriodCollectionReportResponse>>(
    '/reports/monthly-collections',
    { params: cleanParams(params) }
  );
  return res.data.data;
}

export async function fetchFarmerWiseCollectionsReport(
  params: ReportFilterParams
): Promise<FarmerWiseCollectionReportResponse> {
  const res = await http.get<ApiSuccessResponse<FarmerWiseCollectionReportResponse>>(
    '/reports/farmer-wise-collections',
    { params: cleanParams(params) }
  );
  return res.data.data;
}

export async function fetchCowVsBuffaloReport(
  params: ReportFilterParams
): Promise<CowVsBuffaloReportResponse> {
  const res = await http.get<ApiSuccessResponse<CowVsBuffaloReportResponse>>(
    '/reports/cow-vs-buffalo',
    { params: cleanParams(params) }
  );
  return res.data.data;
}

export async function fetchMilkQualityReport(
  params: ReportFilterParams
): Promise<MilkQualityReportResponse> {
  const res = await http.get<ApiSuccessResponse<MilkQualityReportResponse>>(
    '/reports/milk-quality',
    { params: cleanParams(params) }
  );
  return res.data.data;
}

export async function fetchPaymentReport(
  params: ReportFilterParams
): Promise<PaymentReportResponse> {
  const res = await http.get<ApiSuccessResponse<PaymentReportResponse>>('/reports/payments', {
    params: cleanParams(params),
  });
  return res.data.data;
}

export async function fetchPendingPaymentReport(
  params: ReportFilterParams
): Promise<PendingPaymentReportResponse> {
  const res = await http.get<ApiSuccessResponse<PendingPaymentReportResponse>>(
    '/reports/pending-payments',
    { params: cleanParams(params) }
  );
  return res.data.data;
}

export async function downloadReportCsv(
  reportType: ReportType,
  params: ReportFilterParams
): Promise<string> {
  const res = await http.get<Blob>(`/reports/${reportType}/export`, {
    params: cleanParams(params),
    responseType: 'blob',
  });

  const fallback = `${reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
  const disposition = res.headers['content-disposition'] as string | undefined;
  const filename = parseFilenameFromHeader(disposition, fallback);

  const blob =
    res.data instanceof Blob
      ? res.data
      : new Blob([res.data], { type: 'text/csv;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return filename;
}
