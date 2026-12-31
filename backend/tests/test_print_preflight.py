import io
import unittest
from PIL import Image
from print_preflight import (asset_ids_for_print, print_placements, effective_dpi, source_dimensions,
                             metadata_dimensions, resolution_report, PT_PER_MM)
from pdf_generator import generate_pdf

def photo_bytes():
    raw=io.BytesIO()
    Image.new("RGB",(1200,800),"#457b9d").save(raw,"JPEG")
    return raw.getvalue()

class PrintPreflightTests(unittest.TestCase):
    def test_dpi_uses_crop_and_zoom(self):
        self.assertEqual(effective_dpi(3600,2400,864,576),300)
        self.assertEqual(effective_dpi(3600,2400,864,576,2),150)
        self.assertEqual(effective_dpi(3600,2400,864,864),200)

    def test_reports_missing_geometry_empty_and_resolution(self):
        pages=[{"items":[{"slot":{"x":0,"y":0,"w":60,"h":100},"item":{"type":"photo","asset_id":"a"}},
                         {"slot":{"x":80,"y":0,"w":40,"h":100},"item":{"type":"photo","asset_id":"b"}},
                         {"slot":{"x":60,"y":0,"w":40,"h":100},"item":None}]}]
        placements,issues=print_placements(pages,{"margin_mm":5,"gap_mm":3},{"0_0":{"zoom":2}},600,800)
        result=resolution_report(placements,{"a":(1200,800)},300,issues)
        self.assertEqual(result["checked"],1)
        self.assertTrue({"invalid_frame","empty_frame","low_dpi","no_bleed"}.issubset({x["code"] for x in result["issues"]}))

    def test_cover_and_divider_photos_collected(self):
        pages=[{"_album_divider":True,"_album_info":{"best_photo_id":"default"},"_divider_style":{"elements":[
            {"type":"photo","photo_id":"divider-custom","w":70,"h":40}]}}]
        profile={"cover":{"front":{"elements":[{"type":"photo","photo_id":"cover-only","w":90,"h":90}]}}}
        self.assertEqual(asset_ids_for_print(pages,profile),{"default","divider-custom","cover-only"})
        placements,_=print_placements(pages,profile,{},600,800)
        self.assertEqual({p[0] for p in placements},{"divider-custom","cover-only"})

    def test_real_dimensions_exif(self):
        image=Image.new("RGB",(120,240))
        exif=Image.Exif();exif[274]=6
        out=io.BytesIO();image.save(out,"JPEG",exif=exif)
        self.assertEqual(source_dimensions(out.getvalue()),(240,120))
        self.assertEqual(metadata_dimensions({"exifInfo":{"exifImageWidth":120,"exifImageHeight":240,"orientation":"6"}}),(240,120))

    def test_cover_only_photo_is_actually_rendered(self):
        profile={"page_size":"20x20","export_dpi":150,"cover":{"front":{"bg":"#ffffff","elements":[
            {"id":"photo1","type":"photo","enabled":True,"photo_id":"cover-only","x":50,"y":50,"w":80,"h":80}]}}}
        data=generate_pdf({"albumName":"Test","assets":[]},[],profile,{"cover-only":photo_bytes()},strict_images=True)
        self.assertIn(b"/Subtype /Image",data)

    def test_strict_export_refuses_unreadable_image(self):
        pages=[{"items":[{"slot":{"x":0,"y":0,"w":100,"h":100},"item":{"type":"photo","asset_id":"x"}}]}]
        with self.assertRaises(ValueError):
            generate_pdf({"albumName":"Test","assets":[]},pages,{"page_size":"A5"},{"x":b"not image"},strict_images=True)

    def test_print_package_cover_dimensions_and_page_counts(self):
        import re
        profile={"page_size":"A5","bleed":True,"bleed_mm":3,"duplex":True,
                 "cover":{"export_print_package":True,"spine_width_mm":8,
                          "front":{"bg":"#ffffff"},"back":{"bg":"#333333"}}}
        body,cover=generate_pdf({"albumName":"Test","assets":[]},[{"items":[]}],profile,{},strict_images=True)
        self.assertEqual(len(re.findall(rb"/Type /Page\b",body)),2)
        self.assertEqual(len(re.findall(rb"/Type /Page\b",cover)),1)
        box=re.search(rb"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)",cover)
        self.assertIsNotNone(box)
        self.assertAlmostEqual(float(box.group(1)),(148*2+8+6)*PT_PER_MM,places=2)
        self.assertAlmostEqual(float(box.group(2)),(210+6)*PT_PER_MM,places=2)
        profile["cover"]["spine_width_mm"]=None
        with self.assertRaises(ValueError):
            generate_pdf({"albumName":"Test","assets":[]},[{"items":[]}],profile,{},strict_images=True)
