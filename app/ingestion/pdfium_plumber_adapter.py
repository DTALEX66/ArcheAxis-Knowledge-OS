"""Versioned PDFium and PDFMiner geometry adapter used by the v2 PDF worker.

PDFium supplies independent text and native rendering. pdfplumber/PDFMiner
supplies actual geometric lines, detected tables and passive annotation objects.
Never execute PDF actions or follow links; no network/sidecar registration.
"""
from __future__ import annotations
import io
import re
from types import SimpleNamespace
import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_raw
from app.ingestion.pdf_geometry_contract import PageGeometry
import pdfplumber
from pdfminer.layout import LTTextBox, LTTextLine
from pdfminer.pdftypes import resolve1
from pdfminer.psparser import literal_name
from pdfminer.utils import decode_text

def _numbers(v,n=None):
    out=tuple(float(resolve1(x)) for x in resolve1(v))
    if (n is not None and len(out)!=n) or not all(__import__('math').isfinite(x) for x in out):raise ValueError('invalid coordinates')
    return out

def _subtype(value):
    return literal_name(resolve1(value))

def _objects(layout):
    for obj in layout:
        if isinstance(obj, (LTTextBox,LTTextLine)):
            yield obj
        elif hasattr(obj,'__iter__'):
            yield from _objects(obj)

def _native_text(value):
    value=value.replace('\r\n','\n').replace('\r','\n')
    return value + '\n' if value and not value.endswith('\n') else value

def _no_whitespace(t):
    return re.sub(r'\s+', '', t)

class Page:
    def __init__(self, native, geometry):
        self.native=native
        self.geometry=geometry
        self.media=_numbers(geometry.page_obj.mediabox,4)
        self.crop=_numbers(geometry.page_obj.cropbox,4)
        self.rotation=geometry.rotation%360
        unit=resolve1(geometry.page_obj.attrs.get("UserUnit",1))
        self.page_geometry=PageGeometry.checked(self.media,self.crop,self.rotation,unit,native.get_bbox(),native.get_rotation(),native.get_size())
        self._blocks=None
        self.projection_note=None
    def _raw_xy(self,x,y):
        x0,y0,x1,y1=self.media
        if self.rotation==0:return x+x0,y+y0
        if self.rotation==90:return x1-y,x+y0
        if self.rotation==180:return x1-x,y1-y
        if self.rotation==270:return y+x0,y1-x
        raise ValueError('invalid page rotation')
    def _top(self,x,y):
        return self.page_geometry.top_left(x,y)
    def _layout_bbox(self,box):
        x0,y0,x1,y1=box
        points=[self._top(*self._raw_xy(x,y)) for x in (x0,x1) for y in (y0,y1)]
        return [min(x for x,y in points),min(y for x,y in points),max(x for x,y in points),max(y for x,y in points)]
    def _blocks_and_lines(self):
        if self._blocks is None:
            output=[]
            for box in _objects(self.geometry.layout):
                lines=[]
                for line in ([box] if isinstance(box,LTTextLine) else list(box)):
                    if not isinstance(line,LTTextLine):continue
                    t=line.get_text().rstrip('\n')
                    if not t.strip():continue
                    lines.append({'bbox':self._layout_bbox(line.bbox),'spans':[{'text':t}]})
                if lines:output.append({'type':0,'bbox':self._layout_bbox(box.bbox),'lines':lines})
            self._blocks=output
        return self._blocks
    def get_text(self,kind=None):
        blocks=self._blocks_and_lines()
        if kind=='dict':return {'blocks':blocks}
        if kind=='blocks':
            rows=[]
            for b in blocks:
                body=''.join(''.join(s['text'] for s in l['spans'])+'\n' for l in b['lines'])
                rows.append((*b['bbox'],body,len(rows),0))
            for im in self.geometry.images:
                # pdfplumber exposes layout coordinates top-left after rotation.
                x0,top,x1,bot=(im[k] for k in ('x0','top','x1','bottom'))
                rawbox=self._layout_bbox((x0,self.geometry.height-bot,x1,self.geometry.height-top))
                rows.append((*rawbox,'',len(rows),1))
            return rows
        if kind is not None:raise ValueError('unknown text projection')
        tp=self.native.get_textpage()
        try:raw=_native_text(tp.get_text_range())
        finally:tp.close()
        projected=''.join(''.join(s['text'] for s in l['spans'])+'\n' for b in blocks for l in b['lines'])
        # A candidate line projection only if both independent engines agree
        # on the non-whitespace *sequence* (not a multiset). Nonmatching
        # layouts retain raw PDFium text and explicitly disclose the difference.
        if _no_whitespace(raw)!=_no_whitespace(projected):
            self.projection_note='PDFium and PDFMiner non-whitespace sequence differed; raw PDFium text retained; parity not qualified'
            return raw
        # Whitespace segmentation is engine-specific. Preserve raw blank
        # separators rather than claiming geometry reconstruction retained them.
        if any(not l.strip() for l in raw.splitlines()):
            self.projection_note='PDFium carries blank lines; raw text retained; parity not qualified'
            return raw
        self.projection_note='PDFium/PDFMiner non-whitespace sequence agrees; PDFMiner geometric line breaks are candidate-specific'
        return projected
    def get_images(self,full=True):
        # Real page image occurrences, not a claim of equivalence to MuPDF
        # resource table (which includes unused entries). Explicit receipt label.
        return self.geometry.images
    def find_tables(self):
        return SimpleNamespace(tables=[SimpleNamespace(row_count=len(t.rows),col_count=max((len(r.cells) for r in t.rows),default=0)) for t in self.geometry.find_tables()])
    def annots(self):
        for ref in resolve1(self.geometry.page_obj.annots or []):
            a=resolve1(ref)
            if not isinstance(a,dict) or 'Subtype' not in a:raise ValueError('invalid annotation dictionary')
            kind=_subtype(a['Subtype'])
            if kind in {'Link','Popup','Widget'}:continue
            xref=getattr(ref,'objid',None)
            if not isinstance(xref,int) or xref<1:raise ValueError('markup lacks stable PDF object identifier')
            x0,y0,x1,y1=_numbers(a['Rect'],4)
            u,v=self._top(x0,y1);w,z=self._top(x1,y0)
            content=resolve1(a.get('Contents',b''))
            if not isinstance(content,(bytes,str)):raise ValueError('invalid annotation contents')
            comment=decode_text(content) if isinstance(content,bytes) else content
            q=_numbers(a.get('QuadPoints',[]))
            if len(q)%2:raise ValueError('invalid markup vertices')
            yield SimpleNamespace(type=(None,kind),xref=xref,rect=(u,v,w,z),info={'content':comment},vertices=[self._top(q[i],q[i+1]) for i in range(0,len(q),2)])
    def get_pixmap(self,dpi):
        raster=self.page_geometry.raster(dpi)
        bitmap=pdfium.PdfBitmap.new_native(raster.width,raster.height,format=pdfium_raw.FPDFBitmap_BGR)
        bitmap.fill_rect((255,255,255,255),0,0,raster.width,raster.height)
        try:
            # Render real pixels at the declared integer extent; do not crop a
            # one-pixel overflow after rendering. Render passive annotations.
            pdfium_raw.FPDF_RenderPageBitmap(bitmap,self.native,0,0,raster.width,raster.height,0,pdfium_raw.FPDF_ANNOT)
            b=io.BytesIO();image=bitmap.to_pil()
            try:image.save(b,format='PNG')
            finally:image.close()
            raw=b.getvalue()
        finally:bitmap.close()
        return SimpleNamespace(tobytes=lambda fmt:raw if fmt=='png' else (_ for _ in ()).throw(ValueError('PNG only')), geometry=raster.receipt())
class Document:
    def __init__(self,raw):
        self.native=pdfium.PdfDocument(raw)
        self.geometry=None;self.pages=[]
        try:
            self.geometry=pdfplumber.open(io.BytesIO(raw),laparams={'boxes_flow':None,'detect_vertical':True})
            if len(self.native)!=len(self.geometry.pages):raise ValueError('independent engine page counts differ')
            for i,p in enumerate(self.geometry.pages):
                native_page=self.native[i]
                try:self.pages.append(Page(native_page,p))
                except BaseException:
                    native_page.close()
                    raise
        except BaseException:
            self.close()
            raise
    def __iter__(self):return iter(self.pages)
    def __getitem__(self,i):return self.pages[i]
    def close(self):
        for p in self.pages:p.native.close()
        if self.geometry is not None:self.geometry.close()
        self.native.close()
