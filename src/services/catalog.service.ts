import Database from 'better-sqlite3';
import { DistributorsRepository, DistributorEntity } from '../db/repositories/distributors.repository';
import { CategoriesRepository, CategoryEntity } from '../db/repositories/categories.repository';
import { SubcategoriesRepository, SubcategoryEntity } from '../db/repositories/subcategories.repository';
import { BrandsRepository, BrandEntity } from '../db/repositories/brands.repository';
import { ProductsRepository, ProductEntity } from '../db/repositories/products.repository';

export type { DistributorEntity, CategoryEntity, SubcategoryEntity, BrandEntity, ProductEntity };

export class CatalogService {
  private readonly distributors: DistributorsRepository;
  private readonly categories: CategoriesRepository;
  private readonly subcategories: SubcategoriesRepository;
  private readonly brands: BrandsRepository;
  private readonly products: ProductsRepository;

  constructor(db: Database.Database) {
    this.distributors = new DistributorsRepository(db);
    this.categories = new CategoriesRepository(db);
    this.subcategories = new SubcategoriesRepository(db);
    this.brands = new BrandsRepository(db);
    this.products = new ProductsRepository(db);
  }

  getDistributors(): DistributorEntity[] {
    return this.distributors.listActive();
  }

  getCategories(distributorId: number): CategoryEntity[] {
    return this.categories.listByDistributor(distributorId);
  }

  getSubcategories(categoryId: number): SubcategoryEntity[] {
    return this.subcategories.listByCategory(categoryId);
  }

  getBrands(subcategoryId: number): BrandEntity[] {
    return this.brands.listBySubcategory(subcategoryId);
  }

  getProducts(subcategoryId: number, brandId?: number): ProductEntity[] {
    return this.products.listBySubcategory(subcategoryId, brandId);
  }

  getProductById(id: number): ProductEntity | null {
    return this.products.findById(id);
  }
}

