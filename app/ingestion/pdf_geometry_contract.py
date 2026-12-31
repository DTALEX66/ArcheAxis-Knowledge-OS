"""Candidate-only versioned PDF geometry; does not reinterpret historical results."""
from __future__ import annotations
from dataclasses import dataclass
from decimal import Decimal, ROUND_CEILING
import math
from typing import Sequence

COORDINATE_SCHEMA="aaos-pdf-crop-top-left-unrotated-v1"
RASTER_SCHEMA="aaos-pdf-device-raster-v1"
COORDINATE_NOTE="New PDF projection only. Do not reinterpret or mutate historical MuPDF anchors/coordinates."

def finite_box(values:Sequence[float]):
    if len(values)!=4:raise ValueError("invalid PDF box arity")
    box=tuple(float(x) for x in values)
    if not all(math.isfinite(x) for x in box) or not(box[0]<box[2] and box[1]<box[3]):
        raise ValueError("invalid PDF box geometry")
    return box

def close_tuple(left,right,tolerance=.001):
    return len(left)==len(right) and all(math.isfinite(float(a)) and math.isfinite(float(b)) and abs(a-b)<=tolerance for a,b in zip(left,right))

def _delta(a,b):
    return Decimal(str(a))-Decimal(str(b))

@dataclass(frozen=True)
class PageGeometry:
    media:tuple[float,...]
    declared_crop:tuple[float,...]
    effective_crop:tuple[float,...]
    rotation:int
    @classmethod
    def checked(cls,media,crop,rotation,user_unit,native_bbox,native_rotation,native_size):
        media,crop=finite_box(media),finite_box(crop)
        if not math.isfinite(float(user_unit)) or float(user_unit)!=1.0:
            raise ValueError("candidate unsupported /UserUnit != 1; cannot qualify physical point geometry")
        if rotation not in (0,90,180,270) or native_rotation!=rotation:
            raise ValueError("PDFium/PDFMiner rotation mismatch")
        effective=finite_box((max(media[0],crop[0]),max(media[1],crop[1]),min(media[2],crop[2]),min(media[3],crop[3])))
        if not close_tuple(effective,native_bbox):raise ValueError("PDFium/PDFMiner effective page box mismatch")
        g=cls(media,crop,effective,rotation)
        if not close_tuple(g.display_size,native_size):raise ValueError("PDFium/PDFMiner display size mismatch")
        return g
    @property
    def width_decimal(self):return _delta(self.effective_crop[2],self.effective_crop[0])
    @property
    def height_decimal(self):return _delta(self.effective_crop[3],self.effective_crop[1])
    @property
    def width(self):return float(self.width_decimal)
    @property
    def height(self):return float(self.height_decimal)
    @property
    def display_decimal(self):
        return (self.height_decimal,self.width_decimal) if self.rotation in (90,270) else (self.width_decimal,self.height_decimal)
    @property
    def display_size(self):return tuple(map(float,self.display_decimal))
    def top_left(self,x,y):return x-self.effective_crop[0],self.effective_crop[3]-y
    def raw(self,x,y):return x+self.effective_crop[0],self.effective_crop[3]-y
    def display(self,x,y):
        w,h=self.width,self.height
        return {0:(x,y),90:(h-y,x),180:(w-x,h-y),270:(y,w-x)}[self.rotation]
    def undisplay(self,x,y):
        w,h=self.width,self.height
        return {0:(x,y),90:(y,h-x),180:(w-x,h-y),270:(w-y,x)}[self.rotation]
    def raster(self,dpi):
        if not isinstance(dpi,int) or isinstance(dpi,bool) or dpi<1:raise ValueError("invalid integer DPI")
        # Calculate ceil before conversion to binary float. At 480pt and 150dpi
        # the exact target is 1000, not ceil(1000.0000000000001).
        width,height=(int((v*Decimal(dpi)/Decimal(72)).to_integral_value(rounding=ROUND_CEILING)) for v in self.display_decimal)
        if width<1 or height<1 or width>2147483647 or height>2147483647:
            raise ValueError("raster dimensions outside native integer domain")
        return RasterGeometry(self,width,height,dpi)
    def receipt(self):
        return {"schema":COORDINATE_SCHEMA,"unit":"pdf-point-user-unit-1","media_box":list(self.media),
                "declared_crop_box":list(self.declared_crop),"effective_crop_box":list(self.effective_crop),
                "rotation_clockwise_degrees":self.rotation,"origin":"unrotated effective CropBox top-left",
                "unrotated_size_pt":[self.width,self.height],"display_size_pt":list(self.display_size),
                "native_geometry_crosscheck":"PDFium+PDFMiner page box, rotation and display size",
                "historical_coordinates":"UNCHANGED_DIFFERENT_SCHEMA"}

@dataclass(frozen=True)
class RasterGeometry:
    page:PageGeometry
    width:int
    height:int
    dpi:int
    def to_device(self,x,y):
        u,v=self.page.display(x,y); w,h=self.page.display_size
        return u*self.width/w,v*self.height/h
    def from_device(self,x,y):
        w,h=self.page.display_size
        return self.page.undisplay(x*w/self.width,y*h/self.height)
    def receipt(self):
        w,h=self.page.display_size
        return {"schema":RASTER_SCHEMA,"coordinate_schema":COORDINATE_SCHEMA,"dpi":self.dpi,
                "width_px":self.width,"height_px":self.height,"size_policy":"ceil exact point*dpi/72",
                "pixel_mapping":"rotated display points scaled to actual raster integer width/height",
                "effective_scale_x":self.width/w,"effective_scale_y":self.height/h,
                "historical_bitmap":"UNCHANGED_DIFFERENT_RENDERER"}
