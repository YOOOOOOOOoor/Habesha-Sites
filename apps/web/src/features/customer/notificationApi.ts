import { CustomerNotificationCountSchema, CustomerNotificationListQuerySchema, CustomerNotificationReadAllSchema, CustomerNotificationReadSchema, CustomerNotificationsResponseSchema } from "@habesha/contracts";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";
import { apiClient } from "@/lib/apiClient";

export async function fetchCustomerNotifications(input:{limit?:number;offset?:number}={}){
  const response=await apiClient.get("/customer/notifications",{params:CustomerNotificationListQuerySchema.parse(input)});
  return CustomerNotificationsResponseSchema.parse(apiSuccessDataOf(response.data));
}
export async function fetchCustomerUnreadCount(){
  const response=await apiClient.get("/customer/notifications/unread-count");
  return CustomerNotificationCountSchema.parse(apiSuccessDataOf(response.data));
}
export async function markCustomerNotificationRead(id:string){
  const response=await apiClient.patch(`/customer/notifications/${encodeURIComponent(id)}/read`);
  return CustomerNotificationReadSchema.parse(apiSuccessDataOf(response.data));
}
export async function markAllCustomerNotificationsRead(){
  const response=await apiClient.post("/customer/notifications/read-all");
  return CustomerNotificationReadAllSchema.parse(apiSuccessDataOf(response.data));
}
