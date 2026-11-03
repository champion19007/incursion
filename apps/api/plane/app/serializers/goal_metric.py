from decimal import Decimal

from rest_framework import serializers

from plane.db.models import ProjectGoalMetric


def metric_value():
    return serializers.DecimalField(
        max_digits=18, decimal_places=4, min_value=Decimal("-1e12"), max_value=Decimal("1e12")
    )


class GoalMetricSerializer(serializers.ModelSerializer):
    start_value = metric_value()
    target_value = metric_value()
    current_value = metric_value()
    progress_percent = serializers.SerializerMethodField()

    class Meta:
        model = ProjectGoalMetric
        fields = (
            "id",
            "name",
            "unit",
            "start_value",
            "target_value",
            "current_value",
            "progress_percent",
            "updated_at",
        )
        read_only_fields = ("id", "updated_at")

    def validate(self, attrs):
        start = attrs.get("start_value", self.instance.start_value if self.instance else Decimal(0))
        target = attrs.get("target_value", self.instance.target_value if self.instance else None)
        if target == start:
            raise serializers.ValidationError({"target_value": "The target must differ from the starting value."})
        return attrs

    def get_progress_percent(self, obj):
        progress = (obj.current_value - obj.start_value) * 100 / (obj.target_value - obj.start_value)
        return float(max(Decimal(0), min(Decimal(100), progress)).quantize(Decimal("0.01")))

    def create(self, validated_data):
        instance = ProjectGoalMetric(**validated_data)
        instance.save(disable_auto_set_user=True)
        return instance

    def update(self, instance, validated_data):
        for key, value in validated_data.items():
            setattr(instance, key, value)
        instance.save(disable_auto_set_user=True)
        return instance
