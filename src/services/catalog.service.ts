import Database from 'better-sqlite3';
import { CategoriesRepository, CategoryEntity } from '../db/repositories/categories.repository';
import { SubcategoriesRepository, SubcategoryEntity } from '../db/repositories/subcategories.repository';
import { ProductsRepository, ProductEntity } from '../db/repositories/products.repository';

export type { CategoryEntity, SubcategoryEntity, ProductEntity };

export class CatalogService {
  private readonly categories: CategoriesRepository;
  private readonly subcategories: SubcategoriesRepository;
  private readonly products: ProductsRepository;

  constructor(db: Database.Database) {
    this.categories = new CategoriesRepository(db);
    this.subcategories = new SubcategoriesRepository(db);
    this.products = new ProductsRepository(db);
  }

  getCategories(): CategoryEntity[] {
    return this.categories.listActive();
  }

  getSubcategories(categoryId: number): SubcategoryEntity[] {
    return this.subcategories.listByCategory(categoryId) as SubcategoryEntity[];
  }

  getProducts(subcategoryId: number): ProductEntity[] {
    return this.products.listBySubcategory(subcategoryId);
  }

  getProductById(id: number): ProductEntity | null {
    return this.products.findById(id);
  }
}

