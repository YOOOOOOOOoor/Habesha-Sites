import { Drawer as DrawerPrimitive } from "@base-ui/react/drawer";
import type { ComponentProps, HTMLAttributes } from "react";

export const Drawer = DrawerPrimitive.Root;
export const DrawerTrigger = DrawerPrimitive.Trigger;
export const DrawerClose = DrawerPrimitive.Close;

export function DrawerContent({ className = "", children, ...props }: ComponentProps<typeof DrawerPrimitive.Content>) {
  return <DrawerPrimitive.Portal>
    <DrawerPrimitive.Backdrop className="public-mobile-drawer__backdrop" data-slot="drawer-backdrop" />
    <DrawerPrimitive.Viewport className="public-mobile-drawer__viewport" data-slot="drawer-viewport">
      <DrawerPrimitive.Popup className="public-mobile-drawer__popup" data-slot="drawer-popup">
        <DrawerPrimitive.Content className={`public-mobile-drawer__content ${className}`.trim()} data-slot="drawer-content" {...props}>{children}</DrawerPrimitive.Content>
      </DrawerPrimitive.Popup>
    </DrawerPrimitive.Viewport>
  </DrawerPrimitive.Portal>;
}

export function DrawerHeader({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`public-mobile-drawer__header ${className}`.trim()} {...props} />;
}

export function DrawerTitle({ className = "", ...props }: ComponentProps<typeof DrawerPrimitive.Title>) {
  return <DrawerPrimitive.Title className={`public-mobile-drawer__title ${className}`.trim()} {...props} />;
}

export function DrawerDescription({ className = "", ...props }: ComponentProps<typeof DrawerPrimitive.Description>) {
  return <DrawerPrimitive.Description className={`public-mobile-drawer__description ${className}`.trim()} {...props} />;
}
