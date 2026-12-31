import json
import os
import unittest
from unittest.mock import patch, AsyncMock
from ai_designer import DesignRequest, DesignTheme, validate_design, contrast, paper_color, plan_design

THEME={"name":"Beach","paper":"#dddddd","ink":"#cccccc","font":"serif","align":"left","italic":False,"preferred_layout":"gallery"}
REQ=DesignRequest(prompt="Elegant beach theme",pages=[{"page_id":2,"photos":2,"captions":0,
    "options":[{"style":"gallery","fit":0.88,"known":True},{"style":"keep","fit":0,"known":False}]}])

class DesignerTests(unittest.IsolatedAsyncioTestCase):
    def test_contrast_and_hex_validation(self):
        theme=DesignTheme(**THEME)
        self.assertGreaterEqual(contrast(theme.paper,theme.ink),4.5)
        with self.assertRaises(ValueError):DesignTheme(**{**THEME,"paper":"url(http://test)"})

    def test_reject_model_invented_page_or_layout(self):
        for choices in [[{"page_id":7,"style":"gallery"}],[{"page_id":2,"style":"hero"}],
                       [{"page_id":2,"style":"gallery"},{"page_id":2,"style":"gallery"}]]:
            with self.assertRaises(ValueError):validate_design(json.dumps({"theme":THEME,"choices":choices}),REQ)
        result=validate_design(json.dumps({"theme":THEME,"choices":[{"page_id":2,"style":"gallery"}]}),REQ)
        self.assertEqual(result["choices"][0]["style"],"gallery")

    def test_paper_color_validates_project_data(self):
        self.assertEqual(paper_color({"_studio_theme":{"paper":"#AABBCC"}}),"#AABBCC")
        for page in [{},{"_studio_theme":"broken"},{"_studio_theme":{"paper":"red"}}]:
            self.assertIsNone(paper_color(page))

    async def test_design_request_only_contains_summary(self):
        response=AsyncMock();response.raise_for_status=lambda:None
        response.json=lambda:{"message":{"content":json.dumps({"theme":THEME,"choices":[{"page_id":2,"style":"gallery"}]})}}
        client=AsyncMock();client.post.return_value=response
        with patch.dict(os.environ,{"STUDIO_OLLAMA_MODEL":"test","STUDIO_OLLAMA_URL":"http://ollama:11434"}):
            with patch("ai_provider.httpx.AsyncClient") as constructor:
                constructor.return_value.__aenter__=AsyncMock(return_value=client)
                constructor.return_value.__aexit__=AsyncMock(return_value=False)
                result=await plan_design(REQ)
        self.assertEqual(result["theme"]["name"],"Beach")
        payload=client.post.call_args.kwargs["json"]
        self.assertNotIn("images",payload["messages"][1])
        self.assertEqual(json.loads(payload["messages"][1]["content"]),REQ.model_dump())

class ExportThemeTests(unittest.TestCase):
    def test_pdf_and_svg_paper(self):
        import io
        import xml.etree.ElementTree as ET
        from reportlab.pdfgen import canvas
        from pdf_generator import _draw_photo_page_fast
        from svg_exporter import _build_page_svg, SVG_NS
        page={"items":[],"_studio_theme":{"paper":"#224466"}}
        buffer=io.BytesIO()
        cv=canvas.Canvas(buffer,pagesize=(210,297),pageCompression=0)
        _draw_photo_page_fast(cv,page,{},210,297,10,10,10,10,3,0)
        cv.showPage();cv.save()
        self.assertIn(b".133333 .266667 .4 rg",buffer.getvalue())
        svg=_build_page_svg(2,page,{}, {}, {}, 3,210,297,5,3)
        root=ET.fromstring(svg)
        rect=root.find(f"{{{SVG_NS}}}g[@id='background']/{{{SVG_NS}}}rect")
        self.assertEqual(rect.get("fill"),"#224466")

    def test_svg_freeform_layer_order(self):
        import xml.etree.ElementTree as ET
        from svg_exporter import _build_page_svg, SVG_NS
        slot={"x":0,"y":0,"w":100,"h":100}
        page={"_studio_freeform":True,"items":[{"slot":slot,"item":{"type":"caption","text":"Behind"}},
            {"slot":slot,"item":{"type":"photo","asset_id":"missing"}}]}
        root=ET.fromstring(_build_page_svg(2,page,{}, {}, {}, 0,210,297,5,3))
        photos=root.find(f"{{{SVG_NS}}}g[@id='photos']")
        frames=list(photos)
        self.assertEqual([frame.get("id") for frame in frames],["frame-2-0","frame-2-1"])
        self.assertTrue(any(elem.text=="Behind" for elem in frames[0].iter()))
