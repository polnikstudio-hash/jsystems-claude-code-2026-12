export interface MetaResponse {
  businessDate: string;
  categories: string[];
  reasonCategories: { complaint: string[]; return: string[] };
  upload: { maxBytes: number; formats: string[] };
}

export interface OrderLookupItem {
  productId: number;
  name: string;
  category: string;
  quantity: number;
  unitPrice: number;
  hasCard?: boolean;
}

export interface OrderLookupHistory {
  date: string;
  productName: string;
  type: string;
  reasonCategory: string;
  source?: string;
}

export interface OrderLookupResponse {
  orderId: number;
  orderDate: string;
  status: string;
  customerId: number;
  items: OrderLookupItem[];
  history: OrderLookupHistory[];
}
