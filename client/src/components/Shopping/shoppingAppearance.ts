import { catMeta } from '../Budget/costsCategories';

/** The same group and row surfaces used by ExpenseModal and MLinkedCosts. */
export const SHOPPING_FORM_GROUP = 'rounded-[16px] bg-surface-secondary p-4';
export const SHOPPING_PHONE_ROW = 'flex items-center gap-1 rounded-[13px] border border-m-rowbr bg-m-ic py-[5px] ps-[10px] pe-1';
export const SHOPPING_PHONE_ACTION = 'flex h-8 w-8 flex-none items-center justify-center rounded-full text-m-faint active:bg-m-ic';

const expenseCategory: Record<string, string> = {
  supermarket: 'groceries', drinks: 'food', drugstore: 'health', bakery: 'food', other: 'shopping',
};

export const shoppingCategoryMeta = (category: string) => catMeta(expenseCategory[category] ?? 'shopping');
