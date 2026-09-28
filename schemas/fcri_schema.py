"""
Pydantic schemas for Honda FCRI Benchmarking.
1:1 mapping with Supabase tables and optimized for Instructor LLM structured extraction.
"""

from typing import Optional, Any
from pydantic import BaseModel, Field, ConfigDict


class FeatureCitation(BaseModel):
    """Co-located feature value and verbatim source citation for auditability."""
    model_config = ConfigDict(extra="ignore")
    
    value: Optional[str] = Field(
        default="NA",
        description="Normalized spec code (e.g. 'PWR', 'MAN', '4WAY', '2WAY', 'O', 'OPTION', 'NA'). Use 'NA' if feature is not available or not applicable."
    )
    quote: Optional[str] = Field(
        default=None,
        description="Verbatim sentence or snippet from source text proving availability. NULL if not available."
    )


class TrimFeatureRecord(BaseModel):
    """Complete seating and interior package for a single vehicle trim."""
    model_config = ConfigDict(extra="ignore")
    
    trim: str = Field(description="Exact trim name, e.g. 'EX-L', 'Touring', 'Limited'")
    msrp: Optional[float] = Field(default=None, description="Base vehicle MSRP numeric value in USD")
    positions: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="Positions | Common codes: ['4', '5', '6', '7', '8']"
    )
    optional_positions: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="Optional Positions | Common codes: ['5', '6', '7', '8', '9']"
    )
    dr_recline: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Recline | Common codes: ['MAN', 'PWR']"
    )
    dr_slide: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Slide | Common codes: ['MAN', 'PWR']"
    )
    dr_height: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Height | Common codes: ['MAN', 'NA', 'PWR']"
    )
    dr_tilt: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Tilt | Common codes: ['NA', 'PWR']"
    )
    dr_lumbar: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Lumbar | Common codes: ['2WAY', '4WAY', 'NA', 'OPTION']"
    )
    dr_cush_ext: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Cush Ext | Common codes: ['MAN', 'NA', 'O', 'OPTION', 'PWR']"
    )
    dr_bolster_adj: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Bolster Adj | Common codes: ['NA', 'O', 'OPTION', 'PWR']"
    )
    dr_memory: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Memory | Common codes: ['NA', 'O', 'OPTION']"
    )
    dr_memory_position_count: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Memory (Position Count) | Common codes: ['10', '2', '3', '6', '8']"
    )
    dr_massage: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Massage | Common codes: ['NA', 'O', 'OPTION']"
    )
    dr_other: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="DR Other | Common codes: ['2 driver profiles with key for memory seating, no limit on driver profiles overall', '2-TONE W/ RED STITCH', '20WAY PWR, 4WAY PWR HEADREST', '24way PWR, USB C, AS Seat Movable via Touchscreen', '2WAY Headrest']"
    )
    dr_wt: Optional[float] = Field(default=None, description="DR WT in kg (or numeric weight)")
    as_recline: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Recline | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    as_slide: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Slide | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    as_height: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Height | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    as_tilt: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Tilt | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    as_lumbar: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Lumbar | Common codes: ['2WAY', '4WAY', 'NA', 'OPTION']"
    )
    as_cush_ext: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Cush Ext | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    as_bolster_adj: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Bolster Adj | Common codes: ['NA', 'OPTION', 'PWR']"
    )
    as_memory: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Memory | Common codes: ['NA', 'O', 'OPTION']"
    )
    as_memory_position_count: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Memory (Position Count) | Common codes: ['2', '3', 'NA']"
    )
    as_massage: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Massage | Common codes: ['NA', 'O', 'OPTION']"
    )
    as_other: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="AS Other | Common codes: ['2-TONE W/ RED STITCH', '20WAY PWR, 4WAY PWR HEADREST, ENTERTAINMENT DISPLAY', '22way PWR', '28way PWR', '2WAY Headrest']"
    )
    as_wt: Optional[float] = Field(default=None, description="AS WT in kg (or numeric weight)")
    fr_heat: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="FR Heat | Common codes: ['NA', 'O', 'OPTION']"
    )
    fr_avs: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="FR AVS | Common codes: ['NA', 'O', 'OPTION']"
    )
    fr_res: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="FR RES | Common codes: ['NA', 'O', 'OPTION']"
    )
    fr_hr_speaker: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="FR HR Speaker | Common codes: ['NA', 'O', 'OPTION']"
    )
    fr_haptics: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="FR Haptics | Common codes: ['NA', 'O']"
    )
    mid_arrangement: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Arrangement | Common codes: ['40/20/40', '50/50', '60/40', 'CAPTAIN', 'Captain']"
    )
    mid_option_arrangement: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Option Arrangement | Common codes: ['35/30/35', '40/20/40', '60/40', 'BENCH', 'CAPTAIN']"
    )
    mid_recline: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Recline | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    mid_slide: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Slide | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    mid_f_d: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID F/D | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    mid_walk_in: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Walk-In | Common codes: ['MAN', 'NA', 'OPTION', 'PWR ONE TOUCH', 'PWR ONE TOUCH+MAN TUMBLE']"
    )
    mid_walk_in_type: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Walk-In Type | Common codes: ['FOLD/SLIDE', 'FOLD/TUMBLE', 'NA', 'SLIDE', 'TIP']"
    )
    mid_row_removable: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID ROW Removable | Common codes: ['NA', 'O', 'STOW N GO']"
    )
    mid_ctr_removable: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID CTR Removable | Common codes: ['NA', 'O', 'OPTION']"
    )
    mid_remote_fold: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Remote Fold | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    mid_remote_raise: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Remote Raise | Common codes: ['NA', 'PWR']"
    )
    mid_heat: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Heat | Common codes: ['NA', 'O', 'OPTION']"
    )
    mid_avs: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID AVS | Common codes: ['NA', 'O', 'OPTION']"
    )
    mid_massage: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Massage | Common codes: ['AN', 'NA', 'O', 'OPTION']"
    )
    mid_zero_g: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID ZERO-G | Common codes: ['NA', 'O', 'OPTION']"
    )
    mid_ottoman: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Ottoman | Common codes: ['NA', 'O', 'OPTION']"
    )
    mid_other: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="MID Other | Common codes: ['16WAY', '3P Option; ARMREST', '4W Head Rest', '4W Head Rest, 4W Lumbar, Shoulder Support, Bolster Adj, headrest Pillow, headrest Speaker', '60 FOLD/SLIDE, 40 TIP/SLIDE']"
    )
    mid_row_wt: Optional[float] = Field(default=None, description="MID ROW WT in kg (or numeric weight)")
    rr_arrangement: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Arrangement | Common codes: ['40/20/40', '50/50', '60/40', 'NA']"
    )
    rr_passengers: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Passengers | Common codes: ['2', '3', 'NA']"
    )
    rr_recline: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Recline | Common codes: ['MAN', 'NA', 'OPTION', 'PWR']"
    )
    rr_remote_fold: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Remote Fold | Common codes: ['NA', 'OPTION', 'PWR']"
    )
    rr_remote_raise: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Remote Raise | Common codes: ['NA', 'OPTION', 'PWR']"
    )
    rr_heat: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Heat | Common codes: ['NA', 'O', 'OPTION']"
    )
    rr_avs: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR AVS | Common codes: ['NA']"
    )
    rr_massage: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Massage | Common codes: ['NA']"
    )
    rr_other: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="RR Other | Common codes: ['2/3 Row Sync. Fold, Fold Down by 2nd Row Switch', '60/40 OPTION', 'Controls in roof console and side lining  for folding', 'Cushion Collapse', 'MAN SLIDE']"
    )
    rr_row_wt: Optional[float] = Field(default=None, description="RR ROW WT in kg (or numeric weight)")
    trim_matl: FeatureCitation = Field(
        default_factory=FeatureCitation,
        description="Trim Mat'l | Common codes: ['?', 'BIO PVC', 'CHROME FREE LTHR', 'CLOTH', 'CLOTH (LEATHER OPTION)']"
    )
    total_weight: Optional[float] = Field(default=None, description="Total Weight in kg (or numeric weight)")

    def to_supabase_row(
        self,
        maker: str,
        model: str,
        my: str,
        pt: str,
        class_code: Optional[str] = None,
        staging_id: Optional[int] = None,
        source_url: Optional[str] = None,
    ) -> dict[str, Any]:
        """Converts this trim record 1:1 into a Supabase fcri_features row dictionary."""
        row: dict[str, Any] = {
            "maker": maker,
            "model": model,
            "my": str(my),
            "pt": pt,
            "class": class_code,
            "trim": self.trim,
            "msrp": self.msrp,
            "staging_id": staging_id,
            "source_url": source_url,
        }
        
        citations: dict[str, str] = {}
        
        # Numeric weights
        for wt_field in ["dr_wt", "as_wt", "mid_row_wt", "rr_row_wt", "total_weight"]:
            row[wt_field] = getattr(self, wt_field, None)
        
        # Feature citations and values
        feature_keys = [
            "positions",
            "optional_positions",
            "dr_recline",
            "dr_slide",
            "dr_height",
            "dr_tilt",
            "dr_lumbar",
            "dr_cush_ext",
            "dr_bolster_adj",
            "dr_memory",
            "dr_memory_position_count",
            "dr_massage",
            "dr_other",
            "as_recline",
            "as_slide",
            "as_height",
            "as_tilt",
            "as_lumbar",
            "as_cush_ext",
            "as_bolster_adj",
            "as_memory",
            "as_memory_position_count",
            "as_massage",
            "as_other",
            "fr_heat",
            "fr_avs",
            "fr_res",
            "fr_hr_speaker",
            "fr_haptics",
            "mid_arrangement",
            "mid_option_arrangement",
            "mid_recline",
            "mid_slide",
            "mid_f_d",
            "mid_walk_in",
            "mid_walk_in_type",
            "mid_row_removable",
            "mid_ctr_removable",
            "mid_remote_fold",
            "mid_remote_raise",
            "mid_heat",
            "mid_avs",
            "mid_massage",
            "mid_zero_g",
            "mid_ottoman",
            "mid_other",
            "rr_arrangement",
            "rr_passengers",
            "rr_recline",
            "rr_remote_fold",
            "rr_remote_raise",
            "rr_heat",
            "rr_avs",
            "rr_massage",
            "rr_other",
            "trim_matl",
        ]
        
        for key in feature_keys:
            feat = getattr(self, key, None)
            if isinstance(feat, FeatureCitation):
                val = feat.value if feat.value is not None else "NA"
                row[key] = val
                if feat.quote:
                    citations[key] = feat.quote
            elif isinstance(feat, dict):
                val = feat.get("value") if feat.get("value") is not None else "NA"
                row[key] = val
                if feat.get("quote"):
                    citations[key] = feat["quote"]
            else:
                row[key] = "NA"
        
        row["verbatim_citations"] = citations
        row["provenance"] = {
            key: {
                "quote": quote,
                "source_url": source_url,
                "source_type": "official_html",
                "status": "official"
            }
            for key, quote in citations.items()
        }
        return row


class PageExtractionResponse(BaseModel):
    """Top-level Instructor extraction model representing an entire OEM comparison page."""
    model_config = ConfigDict(extra="ignore")
    
    maker: str = Field(description="Automaker name in uppercase (e.g. 'HONDA', 'TOYOTA', 'SUBARU')")
    model: str = Field(description="Vehicle model name (e.g. 'CR-V', 'RAV4', 'FORESTER')")
    my: str = Field(description="Model Year (e.g. '2025', '2026')")
    pt: str = Field(description="Powertrain type: 'ICE' (gas), 'FHEV' (hybrid), 'PHEV' (plug-in), 'BEV' (electric)")
    class_code: Optional[str] = Field(default=None, description="Segment class code if known (e.g. 'HD3', 'AD3', 'MPV')")
    trims: list[TrimFeatureRecord] = Field(
        description="List of all vehicle trims found on this comparison page, each with its seating specifications"
    )
    
    def to_supabase_rows(
        self,
        staging_id: Optional[int] = None,
        source_url: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        """Converts all trims in this page extraction into a list of Supabase fcri_features row dicts."""
        return [
            trim.to_supabase_row(
                maker=self.maker,
                model=self.model,
                my=self.my,
                pt=self.pt,
                class_code=self.class_code,
                staging_id=staging_id,
                source_url=source_url,
            )
            for trim in self.trims
        ]