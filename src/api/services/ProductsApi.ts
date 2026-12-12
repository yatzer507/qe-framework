import type { APIResponse } from '@playwright/test';
import { ApiClient } from '../ApiClient';

export interface NewProduct {
  title: string;
  price: number;
  category?: string;
  description?: string;
}

export class ProductsApi extends ApiClient {
  list(params: { limit?: number; skip?: number; select?: string } = {}): Promise<APIResponse> {
    return this.get('/products', params);
  }

  byId(id: number): Promise<APIResponse> {
    return this.get(`/products/${id}`);
  }

  search(q: string): Promise<APIResponse> {
    return this.get('/products/search', { q });
  }

  byCategory(category: string): Promise<APIResponse> {
    return this.get(`/products/category/${encodeURIComponent(category)}`);
  }

  create(product: NewProduct): Promise<APIResponse> {
    return this.post('/products/add', product);
  }

  update(id: number, changes: Partial<NewProduct>): Promise<APIResponse> {
    return this.put(`/products/${id}`, changes);
  }

  remove(id: number): Promise<APIResponse> {
    return this.delete(`/products/${id}`);
  }
}
